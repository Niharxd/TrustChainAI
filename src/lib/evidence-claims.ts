import { z } from 'zod'

export const claimTypeSchema = z.enum([
  'supplier_legal_name',
  'registered_address',
  'registration_number',
  'tax_identification_number',
  'certificate_name',
  'certificate_number',
  'certificate_status',
  'issue_date',
  'expiry_date',
  'financial_year',
  'reporting_period',
  'declared_annual_revenue',
  'delivery_performance',
  'insurance_coverage',
  'compliance_statement',
  'other',
])

const requiredClaimTypes = [
  'supplier_legal_name',
  'registration_number',
  'tax_identification_number',
  'certificate_name',
  'certificate_number',
  'issue_date',
  'expiry_date',
  'declared_annual_revenue',
  'insurance_coverage',
  'compliance_statement',
] as const

export const extractedClaimSchema = z.object({
  claim_type: claimTypeSchema,
  value: z.string().max(4000).nullable(),
  source_page: z.number().int().positive().nullable(),
  source_quote: z.string().min(1).max(4000).nullable(),
  confidence: z.number().min(0).max(1).nullable(),
}).strict().superRefine((claim, context) => {
  if (claim.value === null && (claim.source_page !== null || claim.source_quote !== null || claim.confidence !== null)) {
    context.addIssue({ code: 'custom', message: 'Not-found claims must not include source evidence or confidence.' })
  }
  if (claim.value !== null && (!claim.source_page || !claim.source_quote || claim.confidence === null)) {
    context.addIssue({ code: 'custom', message: 'Found claims require page provenance, a source quotation, and confidence.' })
  }
})

export const geminiExtractionSchema = z.object({
  claims: z.array(extractedClaimSchema),
}).strict().superRefine(({ claims }, context) => {
  const foundTypes = new Set<string>()
  for (const claim of claims) {
    if (claim.claim_type === 'other' && claim.value === null) {
      context.addIssue({ code: 'custom', message: 'Additional claims must include an extracted value.' })
    }
    if (claim.claim_type === 'other') continue
    if (foundTypes.has(claim.claim_type)) {
      context.addIssue({ code: 'custom', message: `Duplicate claim type: ${claim.claim_type}.` })
    }
    foundTypes.add(claim.claim_type)
  }
  for (const claimType of requiredClaimTypes) {
    if (!foundTypes.has(claimType)) {
      context.addIssue({ code: 'custom', message: `Missing required claim type: ${claimType}.` })
    }
  }
})

export type ExtractedClaim = z.infer<typeof extractedClaimSchema>

export function quoteAppearsOnPage(quote: string, pageText: string): boolean {
  const normalize = (value: string) => value.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase()
  return normalize(pageText).includes(normalize(quote))
}
