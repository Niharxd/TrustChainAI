import { z } from 'zod'

export const supplierInputSchema = z.object({
  name: z.string().trim().min(1, 'Enter a supplier name.').max(200, 'Use 200 characters or fewer.'),
  registration_number: z.string().trim().max(160, 'Use 160 characters or fewer.').nullable(),
  tax_identification_number: z.string().trim().max(160, 'Use 160 characters or fewer.').nullable(),
  country_code: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, 'Use a two-letter country code.').nullable(),
  contact_name: z.string().trim().max(160, 'Use 160 characters or fewer.').nullable(),
  contact_email: z.union([z.literal(''), z.email()]).transform((value) => value || null),
  contact_phone: z.string().trim().max(40, 'Use 40 characters or fewer.').nullable(),
  status: z.enum(['active', 'inactive', 'pending_review']),
}).strict()

export const procurementCaseInputSchema = z.object({
  supplier_id: z.uuid('Select a supplier.'),
  title: z.string().trim().min(1, 'Enter a case title.').max(240, 'Use 240 characters or fewer.'),
  description: z.string().trim().min(1, 'Enter a case description.').max(4000, 'Use 4,000 characters or fewer.'),
  category: z.string().trim().max(120, 'Use 120 characters or fewer.').nullable(),
  estimated_contract_value: z.number().finite().nonnegative('Enter a non-negative contract value.').nullable(),
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, 'Use a three-letter currency code.'),
  status: z.enum(['draft', 'in_review', 'completed', 'on_hold']),
}).strict()

export type SupplierInput = z.infer<typeof supplierInputSchema>
export type ProcurementCaseInput = z.infer<typeof procurementCaseInputSchema>

export function displaySupplierStatus(status: string): string {
  return status === 'onboarding' || status === 'pending_review' ? 'Pending review' : status === 'active' ? 'Active' : 'Inactive'
}
