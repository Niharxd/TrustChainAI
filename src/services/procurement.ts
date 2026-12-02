import { supabase } from '../lib/supabase'
import type { Database } from '../types/database'
import type { ProcurementCaseInput, SupplierInput } from '../lib/procurement-validation'

type Supplier = Database['public']['Tables']['suppliers']['Row']
type ProcurementCase = Database['public']['Tables']['procurement_cases']['Row']

function getClient() {
  if (!supabase) throw new Error('Supabase is not connected.')
  return supabase
}

function fail(action: string, error: { message: string }): never {
  throw new Error(`${action}: ${error.message}`)
}

export async function listSuppliers(organizationId: string): Promise<Supplier[]> {
  const { data, error } = await getClient().from('suppliers')
    .select('*').eq('organization_id', organizationId).order('name', { ascending: true })
  if (error) fail('Unable to load suppliers', error)
  return data
}

export async function getSupplier(organizationId: string, supplierId: string): Promise<Supplier> {
  const { data, error } = await getClient().from('suppliers')
    .select('*').eq('organization_id', organizationId).eq('id', supplierId).single()
  if (error) fail('Unable to load supplier', error)
  return data
}

export async function saveSupplier(organizationId: string, input: SupplierInput, supplierId?: string): Promise<Supplier> {
  const client = getClient()
  const result = supplierId
    ? await client.from('suppliers').update(input).eq('organization_id', organizationId).eq('id', supplierId).select('*').single()
    : await client.from('suppliers').insert({ ...input, organization_id: organizationId }).select('*').single()
  if (result.error) fail(supplierId ? 'Unable to update supplier' : 'Unable to create supplier', result.error)
  return result.data
}

export async function listProcurementCases(organizationId: string): Promise<ProcurementCase[]> {
  const { data, error } = await getClient().from('procurement_cases')
    .select('*').eq('organization_id', organizationId).order('created_at', { ascending: false })
  if (error) fail('Unable to load procurement cases', error)
  return data
}

export async function getProcurementCase(organizationId: string, caseId: string): Promise<ProcurementCase> {
  const { data, error } = await getClient().from('procurement_cases')
    .select('*').eq('organization_id', organizationId).eq('id', caseId).single()
  if (error) fail('Unable to load procurement case', error)
  return data
}

export async function saveProcurementCase(
  organizationId: string,
  input: ProcurementCaseInput,
  caseId?: string,
): Promise<ProcurementCase> {
  const client = getClient()
  const result = caseId
    ? await client.from('procurement_cases').update(input).eq('organization_id', organizationId).eq('id', caseId).select('*').single()
    : await client.from('procurement_cases').insert({ ...input, organization_id: organizationId }).select('*').single()
  if (result.error) fail(caseId ? 'Unable to update procurement case' : 'Unable to create procurement case', result.error)
  return result.data
}
