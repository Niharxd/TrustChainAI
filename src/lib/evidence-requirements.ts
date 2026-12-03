export type EvidenceRequirementDefinition = {
  id: string
  label: string
  claimKeys: readonly string[]
  documentHints: readonly string[]
}

export type EvidenceRequirementConfiguration = Readonly<Record<string, readonly EvidenceRequirementDefinition[]>>

const defaultRequirements: readonly EvidenceRequirementDefinition[] = [
  { id: 'supplier-registration', label: 'Supplier registration proof', claimKeys: ['registration_number'], documentHints: ['registration', 'company extract'] },
  { id: 'tax-identification', label: 'Tax identification evidence', claimKeys: ['tax_identification_number'], documentHints: ['tax', 'vat', 'tin'] },
  { id: 'quality-certification', label: 'Quality certification', claimKeys: ['certificate_name', 'certificate_number'], documentHints: ['quality', 'iso', 'certificate'] },
  { id: 'financial-declaration', label: 'Financial declaration', claimKeys: ['declared_annual_revenue'], documentHints: ['financial', 'turnover', 'revenue', 'declaration'] },
  { id: 'delivery-performance', label: 'Delivery performance evidence', claimKeys: ['delivery_performance'], documentHints: ['delivery', 'performance', 'service level'] },
  { id: 'bank-verification', label: 'Bank verification evidence', claimKeys: ['bank_verification'], documentHints: ['bank', 'banking'] },
]

export const DEFAULT_EVIDENCE_REQUIREMENTS: EvidenceRequirementConfiguration = {
  'it-hardware': defaultRequirements,
  default: defaultRequirements,
}

function categoryKey(category: string | null | undefined): string {
  return category?.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-') ?? ''
}

export function getEvidenceRequirements(
  category: string | null | undefined,
  configuration: EvidenceRequirementConfiguration = DEFAULT_EVIDENCE_REQUIREMENTS,
): readonly EvidenceRequirementDefinition[] {
  const key = categoryKey(category)
  return configuration[key] ?? configuration.default ?? []
}
