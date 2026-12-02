export const MAX_EVIDENCE_FILE_SIZE = 20 * 1024 * 1024

const allowedMimeTypes = new Set(['application/pdf'])

export function validateEvidenceFile(file: Pick<File, 'name' | 'size' | 'type'>): string | null {
  if (!allowedMimeTypes.has(file.type) || !file.name.toLowerCase().endsWith('.pdf')) return 'Choose a PDF document.'
  if (file.size <= 0) return 'The selected file is empty.'
  if (file.size > MAX_EVIDENCE_FILE_SIZE) return 'Files must be 20 MB or smaller.'
  return null
}

export function createEvidenceStoragePath(organizationId: string, documentId: string, fileName: string): string {
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
  if (!uuidPattern.test(organizationId)) {
    throw new Error('A valid organization ID is required.')
  }
  if (!uuidPattern.test(documentId)) {
    throw new Error('A valid document ID is required.')
  }

  const safeName = fileName.normalize('NFKC')
    .replace(/[^\w.-]+/g, '_')
    .replace(/^\.+/, '')
    .replace(/^_+/, '')
    .slice(-120)
  if (!safeName) throw new Error('A valid filename is required.')
  return `${organizationId}/${documentId}/${safeName}`
}
