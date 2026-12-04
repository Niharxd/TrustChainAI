import type { Database, Json } from '../types/database.ts'
import { DEFAULT_EVIDENCE_REQUIREMENTS, getEvidenceRequirements, type EvidenceRequirementConfiguration } from './evidence-requirements.ts'

type EvidenceDocument = Pick<
  Database['public']['Tables']['evidence_documents']['Row'],
  'id' | 'organization_id' | 'supplier_id' | 'procurement_case_id' | 'file_name' | 'document_type' | 'extraction_status' | 'expires_at' | 'created_at' | 'storage_path' | 'extracted_content'
>
type EvidenceClaim = Pick<
  Database['public']['Tables']['evidence_claims']['Row'],
  'id' | 'organization_id' | 'evidence_document_id' | 'claim_key' | 'claim_value' | 'page_number' | 'confidence' | 'created_at'
>
type Supplier = Pick<Database['public']['Tables']['suppliers']['Row'], 'id' | 'name'>
type ProcurementCase = Pick<Database['public']['Tables']['procurement_cases']['Row'], 'id' | 'supplier_id' | 'title' | 'category'>

export const SOURCE_RELIABILITY_CATEGORIES = [
  'SELF_DECLARED',
  'SUPPLIER_SUBMITTED',
  'SYSTEM_DERIVED',
  'INDEPENDENTLY_VERIFIED',
] as const

export type SourceReliability = typeof SOURCE_RELIABILITY_CATEGORIES[number]
export type FindingSeverity = 'low' | 'medium' | 'high'
export type RequirementStatus = 'PRESENT' | 'MISSING' | 'EXPIRED' | 'UNVERIFIED' | 'CONFLICTED'

export type SourcePageReference = {
  claimId: string
  documentId: string
  pageNumber: number
}

export type EvidenceSourceRecord = {
  claimId: string
  documentId: string
  supplierId: string | null
  claimKey: string
  value: string | null
  sourceQuote: string | null
  pageNumber: number | null
  extractionConfidence: number | null
  reliability: SourceReliability
}

export type EvidenceFinding = {
  id: string
  type: string
  severity: FindingSeverity
  status: 'OPEN' | 'UNCERTAIN'
  description: string
  relatedClaimIds: string[]
  relatedDocumentIds: string[]
  sourcePages: SourcePageReference[]
  sourceEvidence: EvidenceSourceRecord[]
  explanation: string
  suggestedAction: string
  createdAt: string
  supplierId: string
  supplierName: string
  procurementCaseId: string | null
}

export type EvidenceRequirementResult = {
  id: string
  label: string
  category: string
  status: RequirementStatus
  supplierId: string
  supplierName: string
  procurementCaseId: string | null
  procurementCaseTitle: string | null
  relatedClaimIds: string[]
  relatedDocumentIds: string[]
}

export type EvidenceIntelligenceResult = {
  findings: EvidenceFinding[]
  requirements: EvidenceRequirementResult[]
  sources: EvidenceSourceRecord[]
  evaluatedAt: string
}

type ClaimEvidence = {
  claim: EvidenceClaim
  document: EvidenceDocument
  supplierId: string
  supplierName: string
  value: string | null
  sourceQuote: string | null
}

type Scope = {
  supplier: Supplier
  procurementCase: ProcurementCase | null
  documents: EvidenceDocument[]
  claims: ClaimEvidence[]
}

type MoneyValue = {
  amount: number
  currency: string | null
  unit: string | null
}

const validationCopy: Record<string, { explanation: string; suggestedAction: string }> = {
  certificate_expired: {
    explanation: 'The extracted expiry date is earlier than the evaluation date. This is a date check only; it does not establish whether the certificate is authentic.',
    suggestedAction: 'Ask a reviewer to confirm the source date and request current certificate evidence.',
  },
  evidence_document_expired: {
    explanation: 'The document expiry metadata is earlier than the evaluation date. Original document metadata has not been changed.',
    suggestedAction: 'Review the original document and request a current copy if required.',
  },
  certificate_status_expiry_conflict: {
    explanation: 'A source states that the certificate is valid while its extracted expiry date is in the past.',
    suggestedAction: 'Inspect both source passages and ask the supplier to clarify the certificate status.',
  },
  legal_name_conflict: {
    explanation: 'The normalized legal names differ across source documents. Whitespace, capitalization, and punctuation differences are ignored.',
    suggestedAction: 'Compare the cited legal names with current registration evidence; do not select one automatically.',
  },
  registered_address_conflict: {
    explanation: 'The registered addresses differ after case, punctuation, whitespace, and common street-suffix normalization.',
    suggestedAction: 'Review both source passages and confirm the current registered address with the supplier.',
  },
  registration_identifier_conflict: {
    explanation: 'Registration identifiers differ after harmless punctuation and whitespace normalization.',
    suggestedAction: 'Compare both cited identifiers with an authoritative registry before updating supplier records.',
  },
  tax_identifier_conflict: {
    explanation: 'Tax identifiers differ after harmless punctuation and whitespace normalization.',
    suggestedAction: 'Ask a reviewer to compare the cited identifiers and request clarification from the supplier.',
  },
  certificate_expiry_conflict: {
    explanation: 'Different expiry dates are recorded for the same certificate context.',
    suggestedAction: 'Inspect both certificate passages and request clarification; neither date is selected as correct.',
  },
  financial_value_invalid: {
    explanation: 'The declared annual revenue does not match a supported numeric, currency, and unit format.',
    suggestedAction: 'Review the original quotation and ask for a clearly stated amount, currency, and reporting period.',
  },
  financial_value_conflict: {
    explanation: 'Different normalized annual revenue amounts are reported for the same financial period and currency.',
    suggestedAction: 'Compare both quotations and confirm the reporting period and currency with the supplier.',
  },
  delivery_performance_invalid: {
    explanation: 'The delivery performance value is not a supported percentage between 0 and 100.',
    suggestedAction: 'Review the source quotation and request a clear percentage and reporting period.',
  },
  delivery_performance_conflict: {
    explanation: 'Different delivery percentages are reported for the same reporting period.',
    suggestedAction: 'Compare both source passages and ask the supplier to explain the difference.',
  },
  comparison_context_unavailable: {
    explanation: 'Values differ, but the available source claims do not establish a compatible reporting period or certificate context.',
    suggestedAction: 'Review both quotations and confirm their context before deciding whether they conflict.',
  },
  registration_identifier_missing: {
    explanation: 'The extraction records that no registration identifier was found in the cited document.',
    suggestedAction: 'Request registration evidence; absence from this document does not establish that the supplier is unregistered.',
  },
  registration_identifier_unverified: {
    explanation: 'A registration identifier was extracted, but no authoritative registry integration is available to verify it or determine whether its format is valid for this jurisdiction.',
    suggestedAction: 'Ask a reviewer to check the cited identifier against an authoritative registry.',
  },
  registration_identifier_invalid_format: {
    explanation: 'The extracted registration identifier contains characters outside the supported generic identifier format. This is not a registry lookup.',
    suggestedAction: 'Inspect the quotation and request a correctly formatted identifier; verify it with an authoritative registry.',
  },
  missing_evidence: {
    explanation: 'No matching document or source-backed claim was found for this category requirement.',
    suggestedAction: 'Request the required evidence from the supplier.',
  },
  unverified_evidence: {
    explanation: 'A potentially relevant submission exists, but it does not yet contain a completed, source-backed claim for this requirement.',
    suggestedAction: 'Review the original submission or request clearer evidence. Its presence does not mean it is independently verified.',
  },
}

export function classifySourceReliability(
  document: EvidenceDocument | null,
  claimKey?: string,
): SourceReliability {
  if (!document) return 'SYSTEM_DERIVED'
  const sourceDescription = `${document.file_name} ${document.document_type}`.toLowerCase()
  if (
    /self[\s_-]*(declaration|assessment)|supplier[\s_-]*declaration|questionnaire/.test(sourceDescription) ||
    claimKey === 'compliance_statement'
  ) return 'SELF_DECLARED'
  return 'SUPPLIER_SUBMITTED'
}

function claimValue(value: Json): string | null {
  let candidate: Json | undefined = value
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    candidate = value.value
  }
  if (typeof candidate !== 'string' && typeof candidate !== 'number') return null
  const trimmed = String(candidate).trim()
  return trimmed || null
}

function claimQuote(value: Json): string | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  return typeof value.source_quote === 'string' && value.source_quote.trim() ? value.source_quote : null
}

function normalizedKey(value: string): string {
  return value.trim().toLowerCase().replace(/[\s-]+/g, '_')
}

function storedPageText(document: EvidenceDocument, pageNumber: number): string | null {
  if (!Array.isArray(document.extracted_content)) return null
  for (const item of document.extracted_content) {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) continue
    const page = item as Record<string, Json | undefined>
    if (page.page_number === pageNumber && typeof page.text === 'string') return page.text
  }
  return null
}

function registeredAddressFromQuote(sourceQuote: string): string | null {
  const quote = sourceQuote.replace(/\s+/g, ' ').trim()
  const match = /^(?:Field:\s*)?Registered address\b\s*:?\s*(?:(?:Declared information|Declared value):\s*)?(.+?)\s*$/i.exec(quote)
  return match?.[1]?.trim() || null
}

function isExplicitRegisteredAddress(record: ClaimEvidence): boolean {
  if (!record.sourceQuote || !record.value || record.claim.page_number === null) return false
  const pageText = storedPageText(record.document, record.claim.page_number)
  if (!pageText) return false
  const quotedAddress = registeredAddressFromQuote(record.sourceQuote)
  if (!quotedAddress || normalizeAddress(quotedAddress) !== normalizeAddress(record.value)) return false
  const normalizedQuote = record.sourceQuote.replace(/\s+/g, ' ').trim().toLowerCase()
  const normalizedPageText = pageText.replace(/\s+/g, ' ').trim().toLowerCase()
  return normalizedPageText.includes(normalizedQuote)
}

function effectiveClaimKey(record: ClaimEvidence): string {
  const key = normalizedKey(record.claim.claim_key)
  return key === 'other' && isExplicitRegisteredAddress(record) ? 'registered_address' : key
}

function normalizeIdentity(value: string): string {
  return value.normalize('NFKD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^\p{Letter}\p{Number}]/gu, '')
}

function normalizeAddress(value: string): string {
  return value.normalize('NFKD').replace(/\p{Diacritic}/gu, '').toLowerCase()
    .replace(/\bstreet\b/g, 'st').replace(/\broad\b/g, 'rd').replace(/\bavenue\b/g, 'ave')
    .replace(/\bsuite\b/g, 'ste').replace(/[^\p{Letter}\p{Number}]/gu, '')
}

function parseDate(value: string | null): Date | null {
  if (!value) return null
  const text = value.trim()
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text)
  if (iso) {
    const parsed = new Date(Date.UTC(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])))
    if (parsed.getUTCFullYear() === Number(iso[1]) && parsed.getUTCMonth() === Number(iso[2]) - 1 && parsed.getUTCDate() === Number(iso[3])) return parsed
    return null
  }
  const numeric = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(text)
  if (numeric) {
    const first = Number(numeric[1])
    const second = Number(numeric[2])
    if (first <= 12 && second <= 12) return null
    const day = first > 12 ? first : second
    const month = first > 12 ? second : first
    const parsed = new Date(Date.UTC(Number(numeric[3]), month - 1, day))
    if (parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day) return parsed
    return null
  }
  if (!/[a-z]/i.test(text)) return null
  const parsed = new Date(text)
  return Number.isNaN(parsed.getTime()) ? null : new Date(Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate()))
}

function parseMoney(value: string): MoneyValue | null {
  let text = value.trim().replace(/\s+/g, ' ')
  let currency: string | null = null
  const currencyCode = /(?:^|\s)([A-Z]{3})(?=$|\s)/i.exec(text)
  if (currencyCode) {
    currency = currencyCode[1].toUpperCase()
    text = text.replace(currencyCode[0], ' ').trim()
  }
  for (const [symbol, code] of [['€', 'EUR'], ['£', 'GBP'], ['₹', 'INR'], ['¥', 'JPY'], ['$', 'USD']] as const) {
    if (text.includes(symbol)) {
      if (currency && currency !== code) return null
      currency = code
      text = text.replaceAll(symbol, '').trim()
    }
  }
  let multiplier = 1
  let unit: string | null = null
  const unitMatch = /\s*(thousand|million|billion|bn|k|m|lakh|lakhs|lac|lacs|crore|crores)\s*$/i.exec(text)
  if (unitMatch) {
    unit = unitMatch[1].toLowerCase()
    multiplier = unit === 'thousand' || unit === 'k' ? 1_000
      : unit === 'million' || unit === 'm' ? 1_000_000
        : unit === 'lakh' || unit === 'lakhs' || unit === 'lac' || unit === 'lacs' ? 100_000
          : unit === 'crore' || unit === 'crores' ? 10_000_000 : 1_000_000_000
    text = text.slice(0, unitMatch.index).trim()
  }
  const number = /^-?(?:(?:\d{1,3}(?:[,.]\d{3})+)|(?:\d{1,2}(?:,\d{2})+,\d{3})|\d+)(?:[,.]\d+)?$/.exec(text)
  if (!number) return null
  const lastComma = text.lastIndexOf(',')
  const lastDot = text.lastIndexOf('.')
  let normalized = text
  if (lastComma >= 0 && lastDot >= 0) {
    const decimalSeparator = lastComma > lastDot ? ',' : '.'
    const groupSeparator = decimalSeparator === ',' ? '.' : ','
    normalized = text.replaceAll(groupSeparator, '').replace(decimalSeparator, '.')
  } else if (lastComma >= 0) {
    const decimals = text.length - lastComma - 1
    normalized = decimals > 0 && decimals < 3 ? text.replace(',', '.') : text.replaceAll(',', '')
  }
  const amount = Number(normalized) * multiplier
  if (!Number.isFinite(amount) || amount < 0) return null
  return { amount, currency, unit }
}

function parsePercentage(value: string): number | null {
  const match = /(?:^|\s)(\d{1,3}(?:\.\d+)?)\s*(?:%|percent\b)/i.exec(value.trim())
  if (!match) return null
  const percentage = Number(match[1])
  return percentage >= 0 && percentage <= 100 ? percentage : null
}

function reportingPeriod(value: string | null): string | null {
  if (!value) return null
  const text = value.toLowerCase().replace(/[–—]/g, '-')
  const quarter = /\bq([1-4])\s*(?:fy\s*)?(20\d{2})\b|\b(20\d{2})\s*q([1-4])\b/.exec(text)
  if (quarter) return quarter[2] ? `${quarter[2]}-q${quarter[1]}` : `${quarter[3]}-q${quarter[4]}`
  const range = /\b(?:fy\s*)?(20\d{2})\s*[-/]\s*(?:fy\s*)?(20\d{2}|\d{2})\b/.exec(text)
  if (range) {
    const endingYear = range[2].length === 2 ? `${range[1].slice(0, 2)}${range[2]}` : range[2]
    return `${range[1]}-${endingYear}`
  }
  const year = /\b(?:fy\s*)?(20\d{2})\b/.exec(text)
  return year ? year[1] : null
}

function periodFor(record: ClaimEvidence, allRecords: ClaimEvidence[]): string | null {
  const documentClaims = allRecords.filter((item) => item.document.id === record.document.id)
  const contextClaims = documentClaims.filter((item) => ['financial_year', 'reporting_period'].includes(normalizedKey(item.claim.claim_key)))
  for (const context of contextClaims) {
    const period = reportingPeriod(context.value) ?? reportingPeriod(context.sourceQuote)
    if (period) return period
  }
  return reportingPeriod(record.value) ?? reportingPeriod(record.sourceQuote)
}

function certificateContext(record: ClaimEvidence, allRecords: ClaimEvidence[]): { number: string | null; name: string | null } {
  const related = allRecords.filter((item) => item.document.id === record.document.id)
  const number = related.find((item) => normalizedKey(item.claim.claim_key) === 'certificate_number')?.value
  const name = related.find((item) => normalizedKey(item.claim.claim_key) === 'certificate_name')?.value
  return {
    number: number ? normalizeIdentity(number) : null,
    name: name ? normalizeIdentity(name) : null,
  }
}

function sameCertificateContext(a: ClaimEvidence, b: ClaimEvidence, allRecords: ClaimEvidence[]): boolean {
  if (a.document.id === b.document.id) return true
  const left = certificateContext(a, allRecords)
  const right = certificateContext(b, allRecords)
  if (left.number && right.number) return left.number === right.number
  return Boolean(left.name && right.name && left.name === right.name)
}

function commonCaseId(records: ClaimEvidence[]): string | null {
  const ids = new Set(records.map((record) => record.document.procurement_case_id).filter((value): value is string => value !== null))
  return ids.size === 1 && records.every((record) => !record.document.procurement_case_id || ids.has(record.document.procurement_case_id))
    ? [...ids][0] ?? null
    : null
}

function buildFinding(
  type: string,
  severity: FindingSeverity,
  related: ClaimEvidence[],
  supplier: Supplier,
  createdAt: string,
  description: string,
  options: { status?: 'OPEN' | 'UNCERTAIN'; documentIds?: string[]; caseId?: string | null; suffix?: string } = {},
): EvidenceFinding {
  const relatedClaimIds = [...new Set(related.map((record) => record.claim.id))].sort()
  const relatedDocumentIds = [...new Set([
    ...related.map((record) => record.document.id),
    ...(options.documentIds ?? []),
  ])].sort()
  const sourceEvidence = related.map((record): EvidenceSourceRecord => ({
    claimId: record.claim.id,
    documentId: record.document.id,
    supplierId: record.supplierId,
    claimKey: effectiveClaimKey(record),
    value: record.value,
    sourceQuote: record.sourceQuote,
    pageNumber: record.claim.page_number,
    extractionConfidence: record.claim.confidence,
    reliability: classifySourceReliability(record.document, effectiveClaimKey(record)),
  }))
  const copy = validationCopy[type] ?? {
    explanation: 'This deterministic finding is derived from source-backed evidence and requires human review.',
    suggestedAction: 'Inspect the original source evidence and record a human-reviewed outcome.',
  }
  const identity = relatedClaimIds.length ? relatedClaimIds.join('-') : relatedDocumentIds.join('-')
  return {
    id: `${type}:${supplier.id}:${options.caseId ?? ''}:${identity}:${options.suffix ?? ''}`,
    type,
    severity,
    status: options.status ?? 'OPEN',
    description,
    relatedClaimIds,
    relatedDocumentIds,
    sourcePages: related
      .filter((record): record is ClaimEvidence & { claim: EvidenceClaim & { page_number: number } } => record.claim.page_number !== null)
      .map((record) => ({ claimId: record.claim.id, documentId: record.document.id, pageNumber: record.claim.page_number })),
    sourceEvidence,
    explanation: copy.explanation,
    suggestedAction: copy.suggestedAction,
    createdAt,
    supplierId: supplier.id,
    supplierName: supplier.name,
    procurementCaseId: options.caseId === undefined ? commonCaseId(related) : options.caseId,
  }
}

function addFinding(findings: Map<string, EvidenceFinding>, finding: EvidenceFinding): void {
  findings.set(finding.id, finding)
}

function documentExpiryDate(document: EvidenceDocument): Date | null {
  if (!document.expires_at) return null
  const parsed = new Date(document.expires_at)
  return Number.isNaN(parsed.getTime()) ? null : new Date(Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate()))
}

function isExpired(date: Date, evaluationDate: Date): boolean {
  const today = Date.UTC(evaluationDate.getUTCFullYear(), evaluationDate.getUTCMonth(), evaluationDate.getUTCDate())
  return date.getTime() < today
}

function sourceRecordsFor(
  claims: ClaimEvidence[],
): EvidenceSourceRecord[] {
  return claims.map((record) => ({
    claimId: record.claim.id,
    documentId: record.document.id,
    supplierId: record.supplierId,
    claimKey: effectiveClaimKey(record),
    value: record.value,
    sourceQuote: record.sourceQuote,
    pageNumber: record.claim.page_number,
    extractionConfidence: record.claim.confidence,
    reliability: classifySourceReliability(record.document, effectiveClaimKey(record)),
  }))
}

function makeScopes(
  suppliers: Supplier[],
  cases: ProcurementCase[],
  documents: EvidenceDocument[],
  records: ClaimEvidence[],
): Scope[] {
  const scopes: Scope[] = []
  for (const supplier of suppliers) {
    const supplierCases = cases.filter((item) => item.supplier_id === supplier.id)
    if (!supplierCases.length) {
      const supplierDocuments = documents.filter((item) => item.supplier_id === supplier.id)
      scopes.push({
        supplier,
        procurementCase: null,
        documents: supplierDocuments,
        claims: records.filter((record) => record.supplierId === supplier.id),
      })
      continue
    }
    for (const procurementCase of supplierCases) {
      const caseDocuments = documents.filter((item) => {
        const linkedSupplierId = item.procurement_case_id
          ? cases.find((candidate) => candidate.id === item.procurement_case_id)?.supplier_id
          : null
        const belongsToSupplier = item.supplier_id === supplier.id || linkedSupplierId === supplier.id
        return belongsToSupplier &&
          (item.procurement_case_id === null || item.procurement_case_id === procurementCase.id)
      })
      const caseDocumentIds = new Set(caseDocuments.map((item) => item.id))
      scopes.push({
        supplier,
        procurementCase,
        documents: caseDocuments,
        claims: records.filter((record) => record.supplierId === supplier.id && caseDocumentIds.has(record.document.id)),
      })
    }
  }
  return scopes
}

function requirementStatus(
  scope: Scope,
  requirement: ReturnType<typeof getEvidenceRequirements>[number],
  findings: EvidenceFinding[],
  evaluationDate: Date,
): { status: RequirementStatus; claims: ClaimEvidence[]; documents: EvidenceDocument[] } {
  const keys = new Set(requirement.claimKeys.map(normalizedKey))
  const claims = scope.claims.filter((record) => keys.has(normalizedKey(record.claim.claim_key)) && record.value !== null)
  const hints = requirement.documentHints.map((hint) => hint.toLowerCase())
  const hintedDocuments = scope.documents.filter((document) =>
    hints.some((hint) => `${document.file_name} ${document.document_type}`.toLowerCase().includes(hint)))
  const claimDocuments = scope.documents.filter((document) => claims.some((record) => record.document.id === document.id))
  const documents = [...new Map([...hintedDocuments, ...claimDocuments].map((document) => [document.id, document])).values()]
  if (!documents.length) return { status: 'MISSING', claims, documents }

  const claimIds = new Set(claims.map((record) => record.claim.id))
  const isConflicted = findings.some((finding) =>
    finding.status === 'OPEN' && finding.relatedClaimIds.some((id) => claimIds.has(id)) &&
    ['legal_name_conflict', 'registered_address_conflict', 'registration_identifier_conflict', 'tax_identifier_conflict', 'certificate_expiry_conflict', 'certificate_status_expiry_conflict', 'financial_value_conflict', 'delivery_performance_conflict'].includes(finding.type))
  const certificateConflict = requirement.id === 'quality-certification' && findings.some((finding) =>
    finding.status === 'OPEN' &&
    ['certificate_expiry_conflict', 'certificate_status_expiry_conflict'].includes(finding.type) &&
    finding.relatedDocumentIds.some((id) => documents.some((document) => document.id === id)))
  if (isConflicted || certificateConflict) return { status: 'CONFLICTED', claims, documents }

  const expiredClaim = requirement.id === 'quality-certification' && scope.claims.some((record) =>
    normalizedKey(record.claim.claim_key) === 'expiry_date' &&
    isExpiredDate(parseDate(record.value), evaluationDate))
  const expiredDocument = documents.some((document) => {
    const expiry = documentExpiryDate(document)
    return expiry !== null && isExpired(expiry, evaluationDate)
  })
  if (expiredClaim || expiredDocument) return { status: 'EXPIRED', claims, documents }

  const completeClaims = claims.length > 0 && claims.every((record) =>
    record.document.extraction_status === 'completed' &&
    record.claim.page_number !== null &&
    record.sourceQuote !== null)
  const onlyNamedDocuments = claims.length === 0 || !completeClaims
  return { status: onlyNamedDocuments ? 'UNVERIFIED' : 'PRESENT', claims, documents }
}

function isExpiredDate(date: Date | null, evaluationDate: Date): boolean {
  return date !== null && isExpired(date, evaluationDate)
}

function compareIdentityClaims(
  records: ClaimEvidence[],
  supplier: Supplier,
  createdAt: string,
  findings: Map<string, EvidenceFinding>,
): void {
  const comparisons: Record<string, { type: string; severity: FindingSeverity; normalize: (value: string) => string; label: string }> = {
    supplier_legal_name: { type: 'legal_name_conflict', severity: 'high', normalize: normalizeIdentity, label: 'Supplier legal name' },
    registered_address: { type: 'registered_address_conflict', severity: 'medium', normalize: normalizeAddress, label: 'Registered address' },
    registration_number: { type: 'registration_identifier_conflict', severity: 'high', normalize: normalizeIdentity, label: 'Registration identifier' },
    tax_identification_number: { type: 'tax_identifier_conflict', severity: 'high', normalize: normalizeIdentity, label: 'Tax identifier' },
  }
  for (const [key, comparison] of Object.entries(comparisons)) {
    const matching = records.filter((record) => effectiveClaimKey(record) === key && record.value !== null)
    for (let first = 0; first < matching.length; first += 1) {
      for (let second = first + 1; second < matching.length; second += 1) {
        const a = matching[first]
        const b = matching[second]
        const sameDocument = a.document.id === b.document.id
        if (
          (sameDocument && (
            a.claim.page_number === null ||
            b.claim.page_number === null ||
            a.claim.page_number === b.claim.page_number ||
            !a.sourceQuote ||
            !b.sourceQuote
          )) ||
          comparison.normalize(a.value!) === comparison.normalize(b.value!)
        ) continue
        const description = sameDocument
          ? `${comparison.label} differs between pages ${a.claim.page_number} and ${b.claim.page_number} of ${a.document.file_name}.`
          : `${comparison.label} differs across ${a.document.file_name} and ${b.document.file_name}.`
        addFinding(findings, buildFinding(
          comparison.type,
          comparison.severity,
          [a, b],
          supplier,
          createdAt,
          description,
        ))
      }
    }
  }
}

function comparePeriodClaims(
  key: 'declared_annual_revenue' | 'delivery_performance',
  records: ClaimEvidence[],
  supplier: Supplier,
  createdAt: string,
  allRecords: ClaimEvidence[],
  findings: Map<string, EvidenceFinding>,
): void {
  const matching = records.filter((record) => normalizedKey(record.claim.claim_key) === key && record.value !== null)
  for (let first = 0; first < matching.length; first += 1) {
    for (let second = first + 1; second < matching.length; second += 1) {
      const a = matching[first]
      const b = matching[second]
      if (a.document.id === b.document.id) continue
      const firstPeriod = periodFor(a, allRecords)
      const secondPeriod = periodFor(b, allRecords)
      if (firstPeriod && secondPeriod && firstPeriod !== secondPeriod) continue
      const type = key === 'declared_annual_revenue' ? 'financial_value_conflict' : 'delivery_performance_conflict'
      if (!firstPeriod || !secondPeriod) {
        const firstValue = key === 'declared_annual_revenue' ? parseMoney(a.value!)?.amount : parsePercentage(a.value!)
        const secondValue = key === 'declared_annual_revenue' ? parseMoney(b.value!)?.amount : parsePercentage(b.value!)
        if (firstValue === null || firstValue === undefined || secondValue === null || secondValue === undefined || firstValue === secondValue) continue
        addFinding(findings, buildFinding(
          'comparison_context_unavailable',
          'low',
          [a, b],
          supplier,
          createdAt,
          `${key === 'declared_annual_revenue' ? 'Annual revenue' : 'Delivery performance'} values differ, but a shared reporting period could not be established.`,
          { status: 'UNCERTAIN' },
        ))
        continue
      }
      if (key === 'declared_annual_revenue') {
        const firstMoney = parseMoney(a.value!)
        const secondMoney = parseMoney(b.value!)
        if (!firstMoney || !secondMoney) continue
        if (!firstMoney.currency || !secondMoney.currency || firstMoney.currency !== secondMoney.currency) {
          addFinding(findings, buildFinding(
            'comparison_context_unavailable',
            'low',
            [a, b],
            supplier,
            createdAt,
            `Annual revenue values for ${firstPeriod} use different or unspecified currencies.`,
            { status: 'UNCERTAIN' },
          ))
          continue
        }
        if (Math.abs(firstMoney.amount - secondMoney.amount) < 0.01) continue
        addFinding(findings, buildFinding(
          type, 'high', [a, b], supplier, createdAt,
          `Annual revenue differs for reporting period ${firstPeriod}: ${a.value} vs ${b.value}.`,
        ))
      } else {
        const firstPercentage = parsePercentage(a.value!)
        const secondPercentage = parsePercentage(b.value!)
        if (firstPercentage === null || secondPercentage === null || firstPercentage === secondPercentage) continue
        addFinding(findings, buildFinding(
          type, 'medium', [a, b], supplier, createdAt,
          `Delivery performance differs for reporting period ${firstPeriod}: ${a.value} vs ${b.value}.`,
        ))
      }
    }
  }
}

function evaluateClaims(
  records: ClaimEvidence[],
  documents: EvidenceDocument[],
  supplier: Supplier,
  evaluationDate: Date,
  createdAt: string,
  findings: Map<string, EvidenceFinding>,
): void {
  for (const record of records) {
    const key = normalizedKey(record.claim.claim_key)
    if (key === 'expiry_date' && record.value) {
      const expiry = parseDate(record.value)
      if (!expiry) {
        addFinding(findings, buildFinding('invalid_expiry_date', 'medium', [record], supplier, createdAt, `Expiry date "${record.value}" could not be parsed safely.`))
      } else if (isExpired(expiry, evaluationDate)) {
        addFinding(findings, buildFinding('certificate_expired', 'high', [record], supplier, createdAt, `Certificate expiry date ${record.value} has passed.`))
      }
    }
    if (key === 'registration_number' && !record.value) {
      addFinding(findings, buildFinding('registration_identifier_missing', 'medium', [record], supplier, createdAt, 'A registration identifier was not found in the document.', { suffix: 'not-found' }))
    }
    if (key === 'registration_number' && record.value) {
      if (!/^[\p{Letter}\p{Number}][\p{Letter}\p{Number}\s./()_-]*$/u.test(record.value.normalize('NFKC').trim())) {
        addFinding(findings, buildFinding('registration_identifier_invalid_format', 'medium', [record], supplier, createdAt, `Registration identifier "${record.value}" contains unsupported characters.`))
      } else {
        addFinding(findings, buildFinding('registration_identifier_unverified', 'low', [record], supplier, createdAt, 'A registration identifier was extracted, but it has not been checked against an authoritative registry.', { status: 'UNCERTAIN' }))
      }
    }
    if (key === 'declared_annual_revenue' && record.value && !parseMoney(record.value)) {
      addFinding(findings, buildFinding('financial_value_invalid', 'medium', [record], supplier, createdAt, `Annual revenue value "${record.value}" is not in a supported numeric format.`))
    }
    if (key === 'delivery_performance' && record.value && parsePercentage(record.value) === null) {
      addFinding(findings, buildFinding('delivery_performance_invalid', 'medium', [record], supplier, createdAt, `Delivery performance value "${record.value}" is not a supported percentage.`))
    }
  }

  for (const document of documents) {
    const expiry = documentExpiryDate(document)
    if (expiry && isExpired(expiry, evaluationDate)) {
      const related = records.filter((record) => record.document.id === document.id && ['certificate_name', 'certificate_number', 'expiry_date'].includes(normalizedKey(record.claim.claim_key)))
      addFinding(findings, buildFinding(
        'evidence_document_expired',
        'high',
        related,
        supplier,
        createdAt,
        `Document expiry metadata for ${document.file_name} has passed.`,
        { documentIds: [document.id], suffix: 'document-expiry' },
      ))
    }
  }

  const statusClaims = records.filter((record) =>
    normalizedKey(record.claim.claim_key) === 'certificate_status' && record.value)
  const expiryClaims = records.filter((record) =>
    normalizedKey(record.claim.claim_key) === 'expiry_date' && record.value)
  for (const status of statusClaims) {
    if (!/\b(valid|active|current|in force)\b/i.test(status.value!)) continue
    for (const expiryClaim of expiryClaims) {
      const expiry = parseDate(expiryClaim.value)
      if (!expiry || !isExpired(expiry, evaluationDate) || !sameCertificateContext(status, expiryClaim, records)) continue
      addFinding(findings, buildFinding(
        'certificate_status_expiry_conflict',
        'high',
        [status, expiryClaim],
        supplier,
        createdAt,
        `The source says the certificate is ${status.value}, but its expiry date ${expiryClaim.value} has passed.`,
      ))
    }
  }

  const expiryRecords = expiryClaims
  for (let first = 0; first < expiryRecords.length; first += 1) {
    for (let second = first + 1; second < expiryRecords.length; second += 1) {
      const a = expiryRecords[first]
      const b = expiryRecords[second]
      if (a.document.id === b.document.id || !sameCertificateContext(a, b, records)) continue
      const firstDate = parseDate(a.value)
      const secondDate = parseDate(b.value)
      if (!firstDate || !secondDate || firstDate.getTime() === secondDate.getTime()) continue
      addFinding(findings, buildFinding(
        'certificate_expiry_conflict',
        'high',
        [a, b],
        supplier,
        createdAt,
        `Expiry dates differ for the same certificate context: ${a.value} vs ${b.value}.`,
      ))
    }
  }

  compareIdentityClaims(records, supplier, createdAt, findings)
  comparePeriodClaims('declared_annual_revenue', records, supplier, createdAt, records, findings)
  comparePeriodClaims('delivery_performance', records, supplier, createdAt, records, findings)
}

export function evaluateEvidenceIntelligence(
  input: {
    documents: EvidenceDocument[]
    claims: EvidenceClaim[]
    suppliers: Supplier[]
    cases: ProcurementCase[]
  },
  options: {
    evaluatedAt?: Date
    requirementConfiguration?: EvidenceRequirementConfiguration
  } = {},
): EvidenceIntelligenceResult {
  const evaluationDate = options.evaluatedAt ?? new Date()
  const evaluatedAt = evaluationDate.toISOString()
  const supplierById = new Map(input.suppliers.map((supplier) => [supplier.id, supplier]))
  const caseById = new Map(input.cases.map((procurementCase) => [procurementCase.id, procurementCase]))
  const documentById = new Map(input.documents.map((document) => [document.id, document]))

  const records = input.claims.flatMap((claim) => {
    const document = documentById.get(claim.evidence_document_id)
    if (!document || document.organization_id !== claim.organization_id) return []
    const linkedCase = document.procurement_case_id ? caseById.get(document.procurement_case_id) : undefined
    const supplierId = document.supplier_id ?? linkedCase?.supplier_id ?? null
    if (!supplierId) return []
    const supplier = supplierById.get(supplierId)
    if (!supplier) return []
    return [{
      claim,
      document,
      supplierId,
      supplierName: supplier.name,
      value: claimValue(claim.claim_value),
      sourceQuote: claimQuote(claim.claim_value),
    }]
  })

  const findings = new Map<string, EvidenceFinding>()
  const documentsBySupplier = new Map<string, EvidenceDocument[]>()
  for (const document of input.documents) {
    const linkedCase = document.procurement_case_id ? caseById.get(document.procurement_case_id) : undefined
    const supplierId = document.supplier_id ?? linkedCase?.supplier_id
    if (!supplierId || !supplierById.has(supplierId)) continue
    const documents = documentsBySupplier.get(supplierId) ?? []
    documents.push(document)
    documentsBySupplier.set(supplierId, documents)
  }
  for (const supplier of input.suppliers) {
    const supplierRecords = records.filter((record) => record.supplierId === supplier.id)
    evaluateClaims(supplierRecords, documentsBySupplier.get(supplier.id) ?? [], supplier, evaluationDate, evaluatedAt, findings)
  }

  const scopes = makeScopes(input.suppliers, input.cases, input.documents, records)
  const requirements: EvidenceRequirementResult[] = []
  const requirementFindings: EvidenceFinding[] = []
  const configuration = options.requirementConfiguration ?? DEFAULT_EVIDENCE_REQUIREMENTS
  for (const scope of scopes) {
    const category = scope.procurementCase?.category?.trim() || 'General'
    for (const requirement of getEvidenceRequirements(scope.procurementCase?.category, configuration)) {
      const result = requirementStatus(scope, requirement, [...findings.values()], evaluationDate)
      const row: EvidenceRequirementResult = {
        id: `${scope.supplier.id}:${scope.procurementCase?.id ?? 'supplier'}:${requirement.id}`,
        label: requirement.label,
        category,
        status: result.status,
        supplierId: scope.supplier.id,
        supplierName: scope.supplier.name,
        procurementCaseId: scope.procurementCase?.id ?? null,
        procurementCaseTitle: scope.procurementCase?.title ?? null,
        relatedClaimIds: [...new Set(result.claims.map((record) => record.claim.id))],
        relatedDocumentIds: result.documents.map((document) => document.id),
      }
      requirements.push(row)
      if (result.status === 'MISSING' || result.status === 'UNVERIFIED') {
        const type = result.status === 'MISSING' ? 'missing_evidence' : 'unverified_evidence'
        const related = result.claims
        const documentIds = result.documents.map((document) => document.id)
        const finding = buildFinding(
          type,
          result.status === 'MISSING' ? 'medium' : 'low',
          related,
          scope.supplier,
          evaluatedAt,
          result.status === 'MISSING'
            ? `${requirement.label} is missing for ${scope.procurementCase?.title ?? scope.supplier.name}.`
            : `${requirement.label} has a potentially relevant submission that needs human review.`,
          {
            documentIds,
            caseId: scope.procurementCase?.id ?? null,
            suffix: requirement.id,
          },
        )
        requirementFindings.push(finding)
      }
    }
  }
  for (const finding of requirementFindings) addFinding(findings, finding)

  const allRecords = records
  const sources = sourceRecordsFor(allRecords)
  const orderedFindings = [...findings.values()].sort((a, b) => {
    const severity = { high: 0, medium: 1, low: 2 }
    return severity[a.severity] - severity[b.severity] || a.description.localeCompare(b.description)
  })
  return { findings: orderedFindings, requirements, sources, evaluatedAt }
}

export type { EvidenceDocument, EvidenceClaim, Supplier, ProcurementCase }
