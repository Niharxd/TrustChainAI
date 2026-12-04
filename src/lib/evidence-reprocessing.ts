import { geminiExtractionSchema, quoteAppearsOnPage } from './evidence-claims.ts'
import type { Json } from '../types/database.ts'

export type EvidenceClaimReplacementRow = {
  organization_id: string
  evidence_document_id: string
  claim_key: string
  claim_value: Json
  page_number: number | null
  confidence: number | null
}

type EvidencePage = {
  page_number: number
  text: string
}

type ReextractionInput = {
  organizationId: string
  documentId: string
  response: unknown
  pages: EvidencePage[]
}

export type EvidenceValidationDiagnostic = {
  code: string
  path: string
  expected: string
  receivedType: string
}

type ZodIssueSummaryInput = {
  code?: string
  expected?: string
  origin?: string
  maximum?: number | bigint
  minimum?: number | bigint
  path: PropertyKey[]
  message: string
}

export class EvidenceClaimValidationError extends Error {
  readonly diagnostics: EvidenceValidationDiagnostic[]

  constructor(diagnostics: EvidenceValidationDiagnostic[]) {
    super('Gemini returned claims that did not pass schema validation.')
    this.name = 'EvidenceClaimValidationError'
    this.diagnostics = diagnostics
  }
}

function getValueAtPath(input: unknown, path: PropertyKey[]): { found: boolean; value: unknown } {
  let value = input
  for (const segment of path) {
    if (typeof segment === 'number' && Array.isArray(value) && segment in value) {
      value = value[segment]
    } else if (typeof segment === 'string' && value !== null && typeof value === 'object' && Object.hasOwn(value, segment)) {
      value = (value as Record<string, unknown>)[segment]
    } else {
      return { found: false, value: undefined }
    }
  }
  return { found: true, value }
}

function getRuntimeType(value: unknown, found: boolean): string {
  if (!found) return 'missing'
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  return typeof value
}

function formatIssuePath(path: PropertyKey[]): string {
  const allowedFields = new Set(['claims', 'claim_type', 'value', 'source_page', 'source_quote', 'confidence'])
  let result = ''
  for (const segment of path) {
    if (typeof segment === 'number') {
      result += `[${segment}]`
    } else if (typeof segment === 'string' && allowedFields.has(segment)) {
      result += result ? `.${segment}` : segment
    } else {
      result += result ? '.<field>' : '<root>'
    }
  }
  return result || '<root>'
}

function expectedForIssue(issue: ZodIssueSummaryInput): string {
  if (issue.code === 'invalid_type') return issue.expected ?? 'valid schema type'
  if (issue.code === 'invalid_value') {
    return issue.path[issue.path.length - 1] === 'claim_type'
      ? 'an allowed claim_type enum value'
      : 'an allowed schema value'
  }
  if (issue.code === 'unrecognized_keys') return 'no unrecognized fields'
  if (issue.code === 'too_big') {
    return issue.origin === 'array' ? `array with at most ${String(issue.maximum)} entries` : `${issue.origin ?? 'value'} within schema maximum`
  }
  if (issue.code === 'too_small') {
    return issue.origin === 'string' ? `string with at least ${String(issue.minimum)} characters` : `${issue.origin ?? 'value'} within schema minimum`
  }
  const missingType = /^Missing required claim type: ([a-z_]+)\.$/.exec(issue.message)
  if (missingType) return `one required claim_type "${missingType[1]}" entry`
  if (issue.message.startsWith('Duplicate claim type:')) return 'one entry for this claim_type'
  if (issue.message === 'Found claim requires a source page.') return 'positive integer source_page for a found claim'
  if (issue.message === 'Found claim requires a source quote.') return 'non-empty source_quote for a found claim'
  if (issue.message === 'Found claim requires confidence.') return 'confidence number from 0 to 1 for a found claim'
  if (issue.message.startsWith('Not-found claim must not include')) return 'null source evidence for a not-found claim'
  if (issue.message === 'Additional claims must include an extracted value.') return 'non-null value for an additional claim'
  return 'valid schema value'
}

function sanitizeZodIssues(response: unknown, issues: ZodIssueSummaryInput[]): EvidenceValidationDiagnostic[] {
  return issues.map((issue) => {
    const missingType = /^Missing required claim type: ([a-z_]+)\.$/.exec(issue.message)
    if (missingType) {
      return {
        code: issue.code ?? 'custom',
        path: formatIssuePath(issue.path),
        expected: `one required claim_type "${missingType[1]}" entry`,
        receivedType: 'missing',
      }
    }
    const received = getValueAtPath(response, issue.path)
    return {
      code: issue.code ?? 'custom',
      path: formatIssuePath(issue.path),
      expected: expectedForIssue(issue),
      receivedType: getRuntimeType(received.value, received.found),
    }
  })
}

export function buildEvidenceClaimReplacementRows({
  organizationId,
  documentId,
  response,
  pages,
}: ReextractionInput): EvidenceClaimReplacementRow[] {
  const parsedClaims = geminiExtractionSchema.safeParse(response)
  if (!parsedClaims.success) {
    throw new EvidenceClaimValidationError(sanitizeZodIssues(response, parsedClaims.error.issues))
  }

  const pageByNumber = new Map(pages.map((page) => [page.page_number, page.text]))
  for (const [index, claim] of parsedClaims.data.claims.entries()) {
    if (claim.value === null) continue
    const sourcePage = claim.source_page ? pageByNumber.get(claim.source_page) : undefined
    if (!sourcePage) {
      throw new EvidenceClaimValidationError([{
        code: 'invalid_provenance',
        path: `claims[${index}].source_page`,
        expected: 'page number present in stored PDF text',
        receivedType: getRuntimeType(claim.source_page, true),
      }])
    }
    if (!claim.source_quote || !quoteAppearsOnPage(claim.source_quote, sourcePage)) {
      throw new EvidenceClaimValidationError([{
        code: 'invalid_provenance',
        path: `claims[${index}].source_quote`,
        expected: `exact source quote present on page ${claim.source_page}`,
        receivedType: getRuntimeType(claim.source_quote, claim.source_quote !== undefined),
      }])
    }
  }

  return parsedClaims.data.claims.map((claim) => ({
    organization_id: organizationId,
    evidence_document_id: documentId,
    claim_key: claim.claim_type,
    claim_value: { value: claim.value, source_quote: claim.source_quote },
    page_number: claim.source_page,
    confidence: claim.confidence,
  }))
}

export async function persistReextractedEvidenceClaims(
  input: ReextractionInput,
  replaceClaimsAtomically: (rows: EvidenceClaimReplacementRow[]) => Promise<number>,
  restorePriorExtractionState?: () => Promise<void>,
): Promise<number> {
  try {
    const rows = buildEvidenceClaimReplacementRows(input)
    return await replaceClaimsAtomically(rows)
  } catch (reason) {
    if (restorePriorExtractionState) await restorePriorExtractionState()
    throw reason
  }
}
