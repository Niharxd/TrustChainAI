import { AlertTriangle, Check, ChevronDown, ChevronUp, ExternalLink, FileText, LoaderCircle, Search, Upload, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react'
import { hasExtractableText, extractPdfPages, type ExtractedPdfPage } from '../lib/pdf-extraction'
import { validateEvidenceFile } from '../lib/evidence-storage'
import { createEvidenceDocumentUrl, listEvidenceClaims, listEvidenceDocuments, markExtractionFailed, requestGeminiExtraction, saveExtractedPdfText, uploadPdfWithProgress } from '../services/evidence'
import { listProcurementCases, listSuppliers } from '../services/procurement'
import type { Database, Json } from '../types/database'

type EvidenceDocument = Database['public']['Tables']['evidence_documents']['Row']
type EvidenceClaim = Database['public']['Tables']['evidence_claims']['Row']
type Supplier = Database['public']['Tables']['suppliers']['Row']
type ProcurementCase = Database['public']['Tables']['procurement_cases']['Row']

type ActiveUpload = {
  fileName: string
  progress: number
  stage: 'uploading' | 'reading' | 'ai'
  page: number
  totalPages: number
}

export function EvidenceWorkspace({ organizationId, organizationRole }: { organizationId?: string; organizationRole?: string }) {
  const [documents, setDocuments] = useState<EvidenceDocument[]>([])
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [cases, setCases] = useState<ProcurementCase[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [supplierId, setSupplierId] = useState('')
  const [caseId, setCaseId] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [fileError, setFileError] = useState('')
  const [uploadError, setUploadError] = useState('')
  const [successNotice, setSuccessNotice] = useState('')
  const [activeUpload, setActiveUpload] = useState<ActiveUpload | null>(null)
  const [runningDocumentId, setRunningDocumentId] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    if (!organizationId) return
    try {
      const [documentRows, supplierRows, caseRows] = await Promise.all([
        listEvidenceDocuments(organizationId),
        listSuppliers(organizationId),
        listProcurementCases(organizationId),
      ])
      setDocuments(documentRows)
      setSuppliers(supplierRows)
      setCases(caseRows)
      setError('')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to load evidence records.')
    } finally {
      setLoading(false)
    }
  }, [organizationId])

  useEffect(() => {
    let active = true
    void Promise.resolve().then(() => { if (active) void refresh() })
    return () => { active = false }
  }, [refresh])

  const availableCases = useMemo(() => cases.filter((item) => item.supplier_id === supplierId), [cases, supplierId])
  const visibleDocuments = useMemo(() => documents.filter((document) => {
    const supplierName = suppliers.find((item) => item.id === document.supplier_id)?.name ?? ''
    return `${document.file_name} ${supplierName}`.toLowerCase().includes(search.trim().toLowerCase())
  }), [documents, search, suppliers])

  if (!organizationId) return <div className="workflow-state error-state" role="alert">Your organization could not be verified.</div>

  function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const selected = event.target.files?.[0] ?? null
    setFileError('')
    if (selected) {
      const validationError = validateEvidenceFile(selected)
      if (validationError) {
        setFile(null)
        setFileError(validationError)
        event.target.value = ''
        return
      }
    }
    setFile(selected)
  }

  async function processAiExtraction(documentId: string, options: { reprocess?: boolean } = {}) {
    if (!organizationId) throw new Error('Your organization could not be verified.')
    setActiveUpload((current) => current ? { ...current, stage: 'ai' } : current)
    setRunningDocumentId(documentId)
    try {
      await requestGeminiExtraction(documentId, options)
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : 'AI extraction failed.'
      if (!options.reprocess) {
        try {
          await markExtractionFailed(organizationId, documentId, message)
        } catch (saveError) {
          const detail = saveError instanceof Error ? saveError.message : 'Unable to save extraction status.'
          throw new Error(`${message} ${detail}`)
        }
      }
      throw reason
    } finally {
      setRunningDocumentId(null)
    }
  }

  async function uploadAndExtract(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setUploadError('')
    setSuccessNotice('')
    setFileError('')
    if (!organizationId) {
      setUploadError('Your organization could not be verified.')
      return
    }
    if (!supplierId) {
      setUploadError('Select a supplier for this document.')
      return
    }
    if (!file) {
      setFileError('Choose a PDF document to upload.')
      return
    }
    const validationError = validateEvidenceFile(file)
    if (validationError) {
      setFileError(validationError)
      return
    }

    const selectedFile = file
    setActiveUpload({ fileName: selectedFile.name, progress: 0, stage: 'uploading', page: 0, totalPages: 0 })
    let document: EvidenceDocument | null = null
    try {
      document = await uploadPdfWithProgress(organizationId, supplierId, caseId || null, selectedFile, (progress) => {
        setActiveUpload((current) => current ? { ...current, progress } : current)
      })
      await refresh()
      setActiveUpload((current) => current ? { ...current, stage: 'reading', progress: 100 } : current)

      let pages: ExtractedPdfPage[]
      try {
        pages = await extractPdfPages(selectedFile, (page, totalPages) => {
          setActiveUpload((current) => current ? { ...current, page, totalPages } : current)
        })
      } catch (reason) {
        const message = reason instanceof Error ? `PDF text extraction failed: ${reason.message}` : 'PDF text extraction failed.'
        await markExtractionFailed(organizationId, document.id, message)
        throw new Error(message)
      }

      await saveExtractedPdfText(organizationId, document.id, pages)
      if (!hasExtractableText(pages)) {
        const message = 'No selectable text was found. This may be a scanned PDF; OCR support is not available yet.'
        await markExtractionFailed(organizationId, document.id, message)
        throw new Error(message)
      }

      await processAiExtraction(document.id)
      setFile(null)
      setSupplierId('')
      setCaseId('')
      setSuccessNotice('PDF uploaded and evidence extraction completed. Review the sourced claims below.')
      const picker = globalThis.document.querySelector<HTMLInputElement>('#evidence-pdf')
      if (picker) picker.value = ''
      await refresh()
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : 'Unable to complete document processing.'
      setUploadError(document ? `The PDF was saved, but document processing did not complete: ${message}` : message)
      if (document && !message.includes('scanned PDF') && !message.includes('PDF text extraction failed')) {
        try {
          await markExtractionFailed(organizationId, document.id, message)
        } catch (saveError) {
          const detail = saveError instanceof Error ? saveError.message : 'Unable to save extraction status.'
          setUploadError(`${message} ${detail}`)
        }
      }
      if (document) await refresh()
    } finally {
      setActiveUpload(null)
    }
  }

  async function retryAi(document: EvidenceDocument) {
    setUploadError('')
    try {
      await processAiExtraction(document.id)
      await refresh()
    } catch (reason) {
      setUploadError(reason instanceof Error ? reason.message : 'AI extraction failed.')
      await refresh()
    }
  }

  async function reprocessAi(document: EvidenceDocument) {
    const confirmed = window.confirm(
      'Re-extract claims from the saved page text? On success, the current claim rows will be replaced atomically. Saved assessments and historical audit entries will not be changed; a new audit event will be appended.',
    )
    if (!confirmed) return
    setUploadError('')
    try {
      await processAiExtraction(document.id, { reprocess: true })
      setSuccessNotice('Evidence claims were re-extracted. Saved assessments and historical audit entries were preserved.')
      await refresh()
    } catch (reason) {
      setUploadError(reason instanceof Error ? reason.message : 'Evidence re-extraction failed.')
      await refresh()
    }
  }

  return <div className="content-stack">
    <section className="panel evidence-intake">
      {successNotice && <div className="form-message success workflow-notice" role="status"><span>{successNotice}</span><button type="button" aria-label="Dismiss notification" onClick={() => setSuccessNotice('')}><X size={14} /></button></div>}
      <div className="evidence-intake-heading"><span className="upload-icon"><Upload size={19} /></span><div><span className="eyebrow">Private evidence intake</span><h2>Upload supplier evidence</h2><p>PDF only · maximum 20 MB · stored in your private organization folder.</p></div></div>
      <form className="evidence-upload-form" onSubmit={(event) => void uploadAndExtract(event)}>
        <div className="workflow-form-row">
          <label>Supplier<select value={supplierId} onChange={(event) => { setSupplierId(event.target.value); setCaseId('') }} required><option value="">Select a supplier</option>{suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}</select></label>
          <label>Procurement case <span className="field-hint">Optional</span><select value={caseId} onChange={(event) => setCaseId(event.target.value)} disabled={!supplierId}><option value="">No case association</option>{availableCases.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
        </div>
        <label className="file-picker" htmlFor="evidence-pdf"><span><FileText size={17} />{file ? file.name : 'Choose a PDF document'}</span><input id="evidence-pdf" type="file" accept="application/pdf,.pdf" onChange={chooseFile} disabled={Boolean(activeUpload)} /><small>{file ? formatFileSize(file.size) : 'PDF · Up to 20 MB'}</small></label>
        {fileError && <p className="field-error" role="alert">{fileError}</p>}
        {activeUpload && <div className="upload-progress" role="status"><div><span>{activeUpload.stage === 'uploading' ? `Uploading ${activeUpload.fileName}` : activeUpload.stage === 'reading' ? `Reading PDF pages · ${activeUpload.fileName}` : 'Gemini is extracting structured claims…'}</span><b>{activeUpload.stage === 'uploading' ? `${activeUpload.progress}%` : activeUpload.stage === 'reading' ? `${activeUpload.page}/${activeUpload.totalPages || '…'} pages` : 'In progress'}</b></div><div className={`progress-track ${activeUpload.stage === 'ai' ? 'progress-indeterminate' : ''}`}><i style={{ width: `${activeUpload.stage === 'uploading' ? activeUpload.progress : activeUpload.stage === 'ai' ? 38 : activeUpload.totalPages ? Math.round((activeUpload.page / activeUpload.totalPages) * 100) : 5}%` }} /></div></div>}
        {uploadError && <div className="form-message error" role="alert"><AlertTriangle size={15} />{uploadError}</div>}
        <div className="evidence-submit-row"><span><AlertTriangle size={14} />AI extraction is assistive; every claim requires human review.</span><button className="button button-primary" type="submit" disabled={Boolean(activeUpload) || !supplierId || !file}><Upload size={15} />{activeUpload ? 'Processing…' : 'Upload and extract'}</button></div>
      </form>
    </section>

    <section className="panel table-panel workflow-panel">
      <div className="table-toolbar workflow-toolbar"><div><h2>Evidence review</h2><p>{loading ? 'Loading evidence records…' : `${documents.length} private document${documents.length === 1 ? '' : 's'}`}</p></div><label className="input-search"><Search size={15} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search documents…" aria-label="Search evidence documents" /></label></div>
      {error ? <div className="workflow-state error-state" role="alert"><b>Evidence records could not be loaded</b><span>{error}</span><button className="button button-secondary" onClick={() => { setLoading(true); void refresh() }}>Retry</button></div>
        : loading ? <div className="workflow-state" role="status"><span className="spinner" />Loading evidence…</div>
          : visibleDocuments.length === 0 ? <div className="workflow-empty"><FileText size={22} /><h3>{documents.length ? 'No documents match this search' : 'No evidence uploaded yet'}</h3><p>{documents.length ? 'Try another document name or supplier.' : 'Upload a supplier PDF to extract page-level text and review evidence claims.'}</p></div>
            : <div className="evidence-review-list">{visibleDocuments.map((document) => <EvidenceReviewCard key={document.id} document={document} organizationId={organizationId} supplier={suppliers.find((item) => item.id === document.supplier_id)} caseTitle={cases.find((item) => item.id === document.procurement_case_id)?.title} busy={runningDocumentId === document.id} canReprocess={organizationRole === 'owner' || organizationRole === 'admin'} onRetry={() => void retryAi(document)} onReprocess={() => void reprocessAi(document)} />)}</div>}
    </section>
    <div className="feature-note"><span className="feature-icon"><AlertTriangle size={18} /></span><div><b>AI output is not proof</b><p>Confidence indicates the model’s extraction certainty only. Inspect the quoted source and original document before using a claim.</p></div></div>
  </div>
}

function EvidenceReviewCard({ document, organizationId, supplier, caseTitle, busy, canReprocess, onRetry, onReprocess }: {
  document: EvidenceDocument
  organizationId?: string
  supplier?: Supplier
  caseTitle?: string
  busy: boolean
  canReprocess: boolean
  onRetry: () => void
  onReprocess: () => void
}) {
  const [expanded, setExpanded] = useState(false)
  const [claims, setClaims] = useState<EvidenceClaim[]>([])
  const [loadingClaims, setLoadingClaims] = useState(false)
  const [claimsError, setClaimsError] = useState('')
  const [openError, setOpenError] = useState('')
  const pages = parseStoredPages(document.extracted_content)
  const hasText = hasExtractableText(pages)

  useEffect(() => {
    if (!expanded || !organizationId) return
    let active = true
    void listEvidenceClaims(organizationId, document.id).then((result) => {
      if (active) setClaims(result)
    }).catch((reason: unknown) => {
      if (active) setClaimsError(reason instanceof Error ? reason.message : 'Unable to load extracted claims.')
    }).finally(() => {
      if (active) setLoadingClaims(false)
    })
    return () => { active = false }
  }, [document.id, document.updated_at, expanded, organizationId])

  function toggleExpanded() {
    if (!expanded) {
      setLoadingClaims(true)
      setClaimsError('')
    }
    setExpanded(!expanded)
  }

  async function openOriginal() {
    setOpenError('')
    const popup = window.open('', '_blank')
    if (!popup) {
      setOpenError('Allow pop-up windows to view the private PDF.')
      return
    }
    popup.opener = null
    try {
      const url = await createEvidenceDocumentUrl(document.storage_path)
      popup.location.replace(url)
    } catch (reason) {
      popup.close()
      setOpenError(reason instanceof Error ? reason.message : 'Unable to open the original document.')
    }
  }

  return <article className="evidence-document">
    <div className="evidence-document-summary">
      <button className="evidence-document-toggle" aria-expanded={expanded} onClick={toggleExpanded}>
        <span className="document-icon"><FileText size={17} /></span><span className="document-copy"><b>{document.file_name}</b><span>{supplier?.name ?? 'Supplier unavailable'}{caseTitle ? ` · ${caseTitle}` : ''}</span></span>
      </button>
      <div className="evidence-document-meta"><span className={`workflow-status ${document.extraction_status === 'completed' ? 'positive' : document.extraction_status === 'failed' ? 'negative' : 'warning'}`}>{statusText(document.extraction_status)}</span><span>{document.document_type}</span><span>{formatFileSize(document.file_size_bytes)}</span><time>{new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(document.created_at))}</time>
        <button className="icon-button" aria-label={expanded ? 'Collapse document review' : 'Expand document review'} onClick={toggleExpanded}>{expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}</button>
      </div>
    </div>
    {expanded && <div className="evidence-review-detail">
      <div className="evidence-review-actions"><button className="button button-secondary" onClick={() => void openOriginal()}><ExternalLink size={14} />View original PDF</button>{canReprocess && hasText && claims.length > 0 && ['completed', 'failed'].includes(document.extraction_status) && <button className="button button-secondary" onClick={onReprocess} disabled={busy || loadingClaims}>{busy ? <><LoaderCircle size={14} className="spin" />Re-extracting…</> : 'Re-extract claims'}</button>}{document.extraction_status === 'failed' && hasText && !loadingClaims && claims.length === 0 && <button className="button button-secondary" onClick={onRetry} disabled={busy}>{busy ? <><LoaderCircle size={14} className="spin" />Extracting…</> : 'Retry AI extraction'}</button>}</div>
      {openError && <p className="field-error" role="alert">{openError}</p>}
      {document.extraction_status === 'failed' && document.extraction_error && <div className="extraction-error" role="alert"><AlertTriangle size={15} /><span>{document.extraction_error}</span></div>}
      <div className="extraction-progress-message">{document.extraction_status === 'processing' && <><LoaderCircle className="spin" size={14} />AI extraction in progress…</>}{document.extraction_status === 'completed' && <><Check size={14} />Extraction completed · review each claim against its source</>}</div>
      <div className="extracted-claims"><div className="claim-list-heading"><div><h3>Extracted claims</h3><p>{claims.length} candidate claim{claims.length === 1 ? '' : 's'} · confidence is not verification</p></div></div>
        {loadingClaims ? <div className="workflow-state compact-state"><span className="spinner" />Loading claims…</div>
          : claimsError ? <div className="extraction-error" role="alert"><AlertTriangle size={15} />{claimsError}</div>
            : claims.length ? <div className="claim-list">{claims.map((claim) => <ClaimCard key={claim.id} claim={claim} />)}</div>
              : document.extraction_status === 'completed' ? <div className="workflow-empty compact-empty"><Check size={18} /><p>No factual claims were returned for this document.</p></div>
                : <div className="workflow-empty compact-empty"><FileText size={18} /><p>{hasText ? 'Claims will appear here after AI extraction completes.' : 'No selectable page text is available. Scanned-PDF OCR is not yet supported.'}</p></div>}
      </div>
      {hasText && <details className="extracted-text-preview"><summary>View extracted page text</summary>{pages.map((page) => <div key={page.page_number}><b>Page {page.page_number}</b><p>{page.text || 'No selectable text on this page.'}</p></div>)}</details>}
    </div>}
  </article>
}

function ClaimCard({ claim }: { claim: EvidenceClaim }) {
  const value = typeof claim.claim_value === 'object' && claim.claim_value !== null && !Array.isArray(claim.claim_value)
    ? claim.claim_value.value
    : claim.claim_value
  const quote = typeof claim.claim_value === 'object' && claim.claim_value !== null && !Array.isArray(claim.claim_value)
    ? claim.claim_value.source_quote
    : null
  const claimValue = typeof value === 'string' || typeof value === 'number' ? String(value) : 'Not found in document'
  const sourceQuote = typeof quote === 'string' ? quote : 'No supporting text; the field was not found.'
  const confidence = claim.confidence == null ? null : Math.round(claim.confidence * 100)
  return <article className="claim-card">
    <div className="claim-heading"><span>{claim.claim_key.replaceAll('_', ' ')}</span><span className="claim-page">Page {claim.page_number ?? '—'}</span></div>
    <b className="claim-value">{claimValue}</b>
    <blockquote>“{sourceQuote}”</blockquote>
    <div className="claim-confidence"><span>Extraction confidence · not verification</span><b>{confidence === null ? 'Not provided' : `${confidence}%`}</b></div>
  </article>
}

function parseStoredPages(content: Json | null): ExtractedPdfPage[] {
  if (!Array.isArray(content)) return []
  return content.flatMap((item) => {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return []
    const pageNumber = item.page_number
    const text = item.text
    if (typeof pageNumber !== 'number' || typeof text !== 'string') return []
    return [{ page_number: pageNumber, text }]
  })
}

function statusText(status: EvidenceDocument['extraction_status']): string {
  if (status === 'completed') return 'Extraction complete'
  if (status === 'failed') return 'Needs attention'
  if (status === 'processing') return 'Processing'
  return 'Awaiting extraction'
}

function formatFileSize(size: number): string {
  if (!size) return 'Size unavailable'
  return size >= 1024 * 1024 ? `${(size / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(size / 1024))} KB`
}
