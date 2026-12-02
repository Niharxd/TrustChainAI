import { ArrowLeft, Building2, Pencil, Plus, Search, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { displaySupplierStatus, supplierInputSchema } from '../lib/procurement-validation'
import { getSupplier, listSuppliers, saveSupplier } from '../services/procurement'
import type { Database } from '../types/database'

type Supplier = Database['public']['Tables']['suppliers']['Row']

export function SuppliersWorkspace({ organizationId, pathname }: { organizationId?: string; pathname: string }) {
  const supplierId = pathname.startsWith('/suppliers/') ? pathname.split('/').pop() : undefined
  if (supplierId) return <SupplierRecord organizationId={organizationId} supplierId={supplierId} />
  return <SupplierDirectory organizationId={organizationId} />
}

function SupplierDirectory({ organizationId }: { organizationId?: string }) {
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [sort, setSort] = useState('name')
  const [formOpen, setFormOpen] = useState(false)
  const [notice, setNotice] = useState('')

  const refresh = useCallback(async () => {
    if (!organizationId) return
    try {
      const currentSuppliers = await listSuppliers(organizationId)
      setSuppliers(currentSuppliers)
      setError('')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to load suppliers.')
    } finally {
      setLoading(false)
    }
  }, [organizationId])

  useEffect(() => {
    let active = true
    void Promise.resolve().then(() => { if (active) void refresh() })
    return () => { active = false }
  }, [refresh])

  const filteredSuppliers = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase()
    return suppliers.filter((supplier) => {
      const matchesQuery = [supplier.name, supplier.registration_number, supplier.country_code, supplier.contact_email]
        .some((value) => value?.toLowerCase().includes(normalizedQuery))
      const matchesStatus = statusFilter === 'all' || supplier.status === statusFilter ||
        (statusFilter === 'pending_review' && supplier.status === 'onboarding')
      return matchesQuery && matchesStatus
    }).sort((left, right) => sort === 'recent'
      ? right.created_at.localeCompare(left.created_at)
      : sort === 'name-desc'
        ? right.name.localeCompare(left.name)
        : left.name.localeCompare(right.name))
  }, [query, sort, statusFilter, suppliers])

  if (!organizationId) return <div className="workflow-state error-state" role="alert">Your organization could not be verified.</div>

  function openCreate() {
    setFormOpen(true)
  }

  return <div className="content-stack">
    {notice && <div className="form-message success workflow-notice" role="status"><span>{notice}</span><button type="button" aria-label="Dismiss notification" onClick={() => setNotice('')}><X size={14} /></button></div>}
    <section className="panel table-panel workflow-panel">
    <div className="table-toolbar workflow-toolbar">
      <div><h2>Supplier directory</h2><p>{loading ? 'Loading organization records…' : `${suppliers.length} supplier${suppliers.length === 1 ? '' : 's'} in this organization`}</p></div>
      <button className="button button-primary" type="button" onClick={openCreate}><Plus size={15} />Add supplier</button>
    </div>
    <div className="workflow-controls">
      <label className="input-search"><Search size={15} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search name, registration, country…" aria-label="Search suppliers" /></label>
      <label className="workflow-select"><span>Status</span><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} aria-label="Filter suppliers by status">
        <option value="all">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option><option value="pending_review">Pending review</option>
      </select></label>
      <label className="workflow-select"><span>Sort by</span><select value={sort} onChange={(event) => setSort(event.target.value)} aria-label="Sort suppliers">
        <option value="name">Name A–Z</option><option value="name-desc">Name Z–A</option><option value="recent">Recently added</option>
      </select></label>
    </div>
    {loading ? <div className="workflow-state" role="status"><span className="spinner" />Loading suppliers…</div>
      : error ? <div className="workflow-state error-state" role="alert"><b>Supplier records could not be loaded</b><span>{error}</span><button className="button button-secondary" onClick={() => { setLoading(true); void refresh() }}>Retry</button></div>
        : filteredSuppliers.length === 0 ? <div className="workflow-empty"><Building2 size={22} /><h3>{suppliers.length ? 'No suppliers match these filters' : 'Your supplier directory is ready'}</h3><p>{suppliers.length ? 'Try another search or status.' : 'Add your first supplier to begin a procurement workflow.'}</p>{!suppliers.length && <button className="button button-secondary" onClick={openCreate}><Plus size={15} />Create supplier</button>}</div>
          : <div className="table-scroll"><table className="workflow-table"><thead><tr><th>Supplier</th><th>Registration / tax ID</th><th>Contact</th><th>Country</th><th>Status</th><th>Added</th></tr></thead><tbody>
            {filteredSuppliers.map((supplier) => <tr key={supplier.id}>
              <td><Link className="workflow-primary-link" to={`/suppliers/${supplier.id}`}><span className="supplier-avatar">{supplier.name.slice(0, 2).toUpperCase()}</span><b>{supplier.name}</b></Link></td>
              <td>{supplier.registration_number || supplier.tax_identification_number || '—'}</td>
              <td>{supplier.contact_email || supplier.contact_name || '—'}</td><td>{supplier.country_code || '—'}</td>
              <td><span className={`workflow-status ${supplier.status === 'active' ? 'positive' : supplier.status === 'inactive' ? 'muted' : 'warning'}`}>{displaySupplierStatus(supplier.status)}</span></td>
              <td><time>{new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(supplier.created_at))}</time></td>
            </tr>)}
          </tbody></table></div>}
    <div className="workflow-table-footer"><span>Showing {filteredSuppliers.length} of {suppliers.length}</span></div>
    {formOpen && <SupplierForm organizationId={organizationId} onClose={() => setFormOpen(false)} onSaved={() => { setFormOpen(false); setNotice('Supplier created successfully.'); void refresh() }} />}
    </section>
  </div>
}

function SupplierRecord({ organizationId, supplierId }: { organizationId?: string; supplierId: string }) {
  const [supplier, setSupplier] = useState<Supplier | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [formOpen, setFormOpen] = useState(false)
  const [notice, setNotice] = useState('')

  const refresh = useCallback(async () => {
    if (!organizationId) return
    try {
      const currentSupplier = await getSupplier(organizationId, supplierId)
      setSupplier(currentSupplier)
      setError('')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to load supplier.')
    } finally {
      setLoading(false)
    }
  }, [organizationId, supplierId])

  useEffect(() => {
    let active = true
    void Promise.resolve().then(() => { if (active) void refresh() })
    return () => { active = false }
  }, [refresh])

  if (!organizationId) return <div className="workflow-state error-state" role="alert">Your organization could not be verified.</div>
  if (loading) return <div className="workflow-state" role="status"><span className="spinner" />Loading supplier record…</div>
  if (error || !supplier) return <section className="panel workflow-state error-state" role="alert"><b>Supplier record unavailable</b><span>{error || 'No supplier was found in this organization.'}</span><Link className="button button-secondary" to="/suppliers"><ArrowLeft size={14} />Back to suppliers</Link></section>

  return <div className="content-stack">
    <Link className="workflow-back" to="/suppliers"><ArrowLeft size={15} />Supplier directory</Link>
    {notice && <div className="form-message success workflow-notice" role="status"><span>{notice}</span><button type="button" aria-label="Dismiss notification" onClick={() => setNotice('')}><X size={14} /></button></div>}
    <section className="panel supplier-record-panel">
      <div className="supplier-record-heading"><span className="supplier-avatar large">{supplier.name.slice(0, 2).toUpperCase()}</span><div><span className="eyebrow">Supplier profile</span><h2>{supplier.name}</h2><p>{supplier.country_code || 'Country not provided'} · Added {new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(supplier.created_at))}</p></div><button className="button button-secondary" onClick={() => setFormOpen(true)}><Pencil size={14} />Edit supplier</button></div>
      <div className="supplier-record-grid">
        <RecordField label="Status"><span className={`workflow-status ${supplier.status === 'active' ? 'positive' : supplier.status === 'inactive' ? 'muted' : 'warning'}`}>{displaySupplierStatus(supplier.status)}</span></RecordField>
        <RecordField label="Registration number">{supplier.registration_number || 'Not provided'}</RecordField>
        <RecordField label="Tax identification number">{supplier.tax_identification_number || 'Not provided'}</RecordField>
        <RecordField label="Contact name">{supplier.contact_name || 'Not provided'}</RecordField>
        <RecordField label="Contact email">{supplier.contact_email || 'Not provided'}</RecordField>
        <RecordField label="Contact phone">{supplier.contact_phone || 'Not provided'}</RecordField>
      </div>
    </section>
    {formOpen && <SupplierForm organizationId={organizationId} supplier={supplier} onClose={() => setFormOpen(false)} onSaved={() => { setFormOpen(false); setNotice('Supplier changes saved successfully.'); void refresh() }} />}
  </div>
}

function RecordField({ label, children }: { label: string; children: ReactNode }) {
  return <div><small>{label}</small><b>{children}</b></div>
}

function SupplierForm({ organizationId, supplier, onClose, onSaved }: {
  organizationId?: string
  supplier?: Supplier
  onClose: () => void
  onSaved: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    if (!organizationId) {
      setError('Your organization could not be verified.')
      return
    }
    const form = new FormData(event.currentTarget)
    const candidate = {
      name: String(form.get('name') ?? ''),
      registration_number: String(form.get('registration_number') ?? '').trim() || null,
      tax_identification_number: String(form.get('tax_identification_number') ?? '').trim() || null,
      country_code: String(form.get('country_code') ?? '').trim() || null,
      contact_name: String(form.get('contact_name') ?? '').trim() || null,
      contact_email: String(form.get('contact_email') ?? '').trim(),
      contact_phone: String(form.get('contact_phone') ?? '').trim() || null,
      status: String(form.get('status') ?? 'pending_review'),
    }
    const parsed = supplierInputSchema.safeParse(candidate)
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Check the supplier details and try again.')
      return
    }
    setBusy(true)
    try {
      await saveSupplier(organizationId, parsed.data, supplier?.id)
      onSaved()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to save supplier.')
    } finally {
      setBusy(false)
    }
  }

  const initialStatus = supplier?.status === 'onboarding' ? 'pending_review' : supplier?.status ?? 'pending_review'
  return <div className="dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
    <section className="action-dialog workflow-dialog" role="dialog" aria-modal="true" aria-labelledby="supplier-form-title">
      <div className="dialog-heading"><div><span className="eyebrow">Supplier management</span><h2 id="supplier-form-title">{supplier ? 'Edit supplier' : 'Add supplier'}</h2></div><button type="button" className="icon-button" aria-label="Close dialog" onClick={onClose}><X size={17} /></button></div>
      {error && <div className="form-message error" role="alert">{error}</div>}
      <form className="workflow-form" onSubmit={(event) => void submit(event)} noValidate>
        <label>Legal supplier name<input name="name" required maxLength={200} defaultValue={supplier?.name ?? ''} autoFocus /></label>
        <div className="workflow-form-row"><label>Registration number<input name="registration_number" maxLength={160} defaultValue={supplier?.registration_number ?? ''} /></label><label>Tax identification number<input name="tax_identification_number" maxLength={160} defaultValue={supplier?.tax_identification_number ?? ''} /></label></div>
        <label>Country code<input name="country_code" maxLength={2} placeholder="e.g. GB" defaultValue={supplier?.country_code ?? ''} /></label>
        <div className="workflow-form-row"><label>Contact name<input name="contact_name" maxLength={160} defaultValue={supplier?.contact_name ?? ''} /></label><label>Contact email<input name="contact_email" type="email" defaultValue={supplier?.contact_email ?? ''} /></label></div>
        <label>Contact phone<input name="contact_phone" type="tel" maxLength={40} defaultValue={supplier?.contact_phone ?? ''} /></label>
        <label>Supplier status<select name="status" defaultValue={initialStatus}><option value="pending_review">Pending review</option><option value="active">Active</option><option value="inactive">Inactive</option></select></label>
        <div className="dialog-footer"><span>Changes are restricted to your organization.</span><button type="button" className="button button-secondary" onClick={onClose}>Cancel</button><button type="submit" className="button button-primary" disabled={busy}>{busy ? 'Saving…' : supplier ? 'Save changes' : 'Create supplier'}</button></div>
      </form>
    </section>
  </div>
}
