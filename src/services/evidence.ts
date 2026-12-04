import { supabase } from '../lib/supabase'
import { supabaseEnvironment } from '../lib/environment'
import { createEvidenceStoragePath, validateEvidenceFile } from '../lib/evidence-storage'
import type { ExtractedPdfPage } from '../lib/pdf-extraction'
import type { Database, Json } from '../types/database'

type EvidenceDocument = Database['public']['Tables']['evidence_documents']['Row']
type EvidenceClaim = Database['public']['Tables']['evidence_claims']['Row']

function getClient() {
  if (!supabase) throw new Error('Supabase is not connected.')
  return supabase
}

function throwServiceError(action: string, error: { message: string }): never {
  throw new Error(`${action}: ${error.message}`)
}

export async function listEvidenceDocuments(organizationId: string): Promise<EvidenceDocument[]> {
  const { data, error } = await getClient().from('evidence_documents')
    .select('*').eq('organization_id', organizationId).order('created_at', { ascending: false })
  if (error) throwServiceError('Unable to load evidence documents', error)
  return data
}

export async function listEvidenceClaims(organizationId: string, documentId: string): Promise<EvidenceClaim[]> {
  const { data, error } = await getClient().from('evidence_claims')
    .select('*').eq('organization_id', organizationId).eq('evidence_document_id', documentId)
    .order('page_number', { ascending: true })
  if (error) throwServiceError('Unable to load extracted claims', error)
  return data
}

export async function listEvidenceClaimsForOrganization(organizationId: string): Promise<EvidenceClaim[]> {
  const { data, error } = await getClient().from('evidence_claims')
    .select('*').eq('organization_id', organizationId).order('created_at', { ascending: true })
  if (error) throwServiceError('Unable to load extracted claims', error)
  return data
}

export async function uploadPdfWithProgress(
  organizationId: string,
  supplierId: string,
  procurementCaseId: string | null,
  file: File,
  onProgress: (progress: number) => void,
): Promise<EvidenceDocument> {
  const validationError = validateEvidenceFile(file)
  if (validationError) throw new Error(validationError)
  if (!supabaseEnvironment.configured || !supabaseEnvironment.url || !supabaseEnvironment.anonKey) {
    throw new Error('Supabase is not connected.')
  }

  const client = getClient()
  const { data: { session }, error: sessionError } = await client.auth.getSession()
  if (sessionError) throw new Error(`Unable to verify your session: ${sessionError.message}`)
  if (!session?.access_token) throw new Error('Your session expired. Sign in again before uploading.')

  const documentId = crypto.randomUUID()
  const storagePath = createEvidenceStoragePath(organizationId, documentId, file.name)
  try {
    await uploadObject(storagePath, file, session.access_token, onProgress)
  } catch (reason) {
    const uploadError = reason instanceof Error ? reason.message : 'The evidence upload failed.'
    const { error: cleanupError } = await client.storage.from('supplier-evidence').remove([storagePath])
    if (cleanupError) {
      throw new Error(`${uploadError} Orphan cleanup also failed: ${cleanupError.message}`)
    }
    throw new Error(`${uploadError} Any partial upload was removed.`)
  }

  const { data, error } = await client.from('evidence_documents').insert({
    id: documentId,
    organization_id: organizationId,
    supplier_id: supplierId,
    procurement_case_id: procurementCaseId,
    storage_path: storagePath,
    file_name: file.name,
    mime_type: file.type,
    file_size_bytes: file.size,
    document_type: 'PDF',
    extraction_status: 'pending',
  }).select('*').single()

  if (error) {
    const { error: cleanupError } = await client.storage.from('supplier-evidence').remove([storagePath])
    if (cleanupError) {
      throw new Error(`Unable to save document metadata: ${error.message}. Storage cleanup also failed: ${cleanupError.message}`)
    }
    throw new Error(`Unable to save document metadata: ${error.message}. The uploaded file was removed.`)
  }
  return data
}

function uploadObject(
  storagePath: string,
  file: File,
  accessToken: string,
  onProgress: (progress: number) => void,
): Promise<void> {
  const encodedPath = storagePath.split('/').map(encodeURIComponent).join('/')
  const endpoint = `${supabaseEnvironment.url}/storage/v1/object/supplier-evidence/${encodedPath}`
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest()
    request.open('POST', endpoint)
    request.setRequestHeader('Authorization', `Bearer ${accessToken}`)
    request.setRequestHeader('apikey', supabaseEnvironment.anonKey!)
    request.setRequestHeader('Content-Type', file.type)
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100))
    }
    request.onerror = () => reject(new Error('The evidence upload failed because the network connection was interrupted.'))
    request.ontimeout = () => reject(new Error('The evidence upload timed out. Please try again.'))
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) {
        onProgress(100)
        resolve()
        return
      }
      let message = `Storage rejected the upload (HTTP ${request.status}).`
      try {
        const response = JSON.parse(request.responseText) as { message?: string }
        if (response.message) message = response.message
      } catch {
        // Keep the response body private and use a safe status-based message.
      }
      reject(new Error(message))
    }
    request.send(file)
  })
}

export async function saveExtractedPdfText(
  organizationId: string,
  documentId: string,
  pages: ExtractedPdfPage[],
): Promise<void> {
  const extractedContent: Json = pages.map(({ page_number, text }) => ({ page_number, text }))
  const { error } = await getClient().from('evidence_documents').update({
    extracted_content: extractedContent,
    extraction_status: 'pending',
    extraction_error: null,
  }).eq('organization_id', organizationId).eq('id', documentId)
  if (error) throwServiceError('Unable to save extracted PDF text', error)
}

export async function markExtractionFailed(
  organizationId: string,
  documentId: string,
  message: string,
): Promise<void> {
  const { error } = await getClient().from('evidence_documents').update({
    extraction_status: 'failed',
    extraction_error: message,
  }).eq('organization_id', organizationId).eq('id', documentId)
  if (error) throwServiceError('Unable to save the extraction error', error)
}

export async function createEvidenceDocumentUrl(storagePath: string): Promise<string> {
  const { data, error } = await getClient().storage.from('supplier-evidence').createSignedUrl(storagePath, 60)
  if (error) throwServiceError('Unable to open the private document', error)
  return data.signedUrl
}

export async function requestGeminiExtraction(
  documentId: string,
  options: { reprocess?: boolean } = {},
): Promise<void> {
  const { error } = await getClient().functions.invoke('extract-evidence', {
    body: { documentId, ...(options.reprocess ? { reprocess: true } : {}) },
  })
  if (!error) return
  let message = error.message
  if (error.context instanceof Response) {
    try {
      const body = await error.context.clone().json() as {
        error?: unknown
        validationIssues?: unknown
      }
      if (typeof body.error === 'string') message = body.error
      if (Array.isArray(body.validationIssues)) {
        const diagnostics = body.validationIssues
          .filter((item): item is { code: string; path: string; expected: string; receivedType: string } =>
            item !== null
            && typeof item === 'object'
            && 'code' in item && typeof item.code === 'string'
            && 'path' in item && typeof item.path === 'string'
            && 'expected' in item && typeof item.expected === 'string'
            && 'receivedType' in item && typeof item.receivedType === 'string')
          .slice(0, 20)
          .map((item) => `${item.path} (${item.code}): expected ${item.expected}, received ${item.receivedType}`)
        if (diagnostics.length) message += ` Validation issues: ${diagnostics.join('; ')}`
      }
    } catch {
      message = error.message
    }
  }
  throw new Error(`AI extraction failed: ${message}`)
}
