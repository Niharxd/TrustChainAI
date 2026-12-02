import { ArrowLeft, ClipboardCheck, Plus, Search, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { procurementCaseInputSchema } from '../lib/procurement-validation'
import { getProcurementCase, listProcurementCases, listSuppliers, saveProcurementCase } from '../services/procurement'
import type { Database } from '../types/database'

type Supplier = Database['public']['Tables']['suppliers']['Row']
type ProcurementCase = Database['public']['Tables']['procurement_cases']['Row']

const caseStatusLabels: Record<ProcurementCase['status'], string> = {
  draft: 'Draft',
  in_review: 'In review',
  completed: 'Completed',
  on_hold: 'On hold',
}

export function ProcurementCasesWorkspace({ organizationId, pathname }: { organizationId?: string; pathname: string }) {
  const caseId = pathname.startsWith('/cases/') ? pathname.split('/').pop() : undefined
  if (caseId) return <ProcurementCaseRecord organizationId={organizationId} caseId={caseId} />
  return <CaseDirectory organizationId={organizationId} />
}

function CaseDirectory({ organizationId }: { organizationId?: string }) {
  const [cases, setCases] = useState<ProcurementCase[]>([])
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [formOpen, setFormOpen] = useState(false)
  const [notice, setNotice] = useState('')

  const refresh = useCallback(async () => {
    if (!organizationId) return
    try {
      const [caseRows, supplierRows] = await Promise.all([listProcurementCases(organizationId), listSuppliers(organizationId)])
      setCases(caseRows)
      setSuppliers(supplierRows)
      setError('')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to load procurement cases.')
    } finally {
      setLoading(false)
    }
  }, [organizationId])

  useEffect(() => {
    let active = true
    void Promise.resolve().then(() => { if (active) void refresh() })
    return () => { active = false }
  }, [refresh])

  const visibleCases = useMemo(() => cases.filter((item) => {
    const supplierName = suppliers.find((supplier) => supplier.id === item.supplier_id)?.name ?? ''
    return (statusFilter === 'all' || item.status === statusFilter) &&
      `${item.title} ${item.category ?? ''} ${supplierName}`.toLowerCase().includes(query.trim().toLowerCase())
  }), [cases, query, statusFilter, suppliers])

  if (!organizationId) return <div className="workflow-state error-state" role="alert">Your organization could not be verified.</div>
  return <div className="content-stack">
    {notice && <div className="form-message success workflow-notice" role="status"><span>{notice}</span><button type="button" aria-label="Dismiss notification" onClick={() => setNotice('')}><X size={14} /></button></div>}
    <section className="panel table-panel workflow-panel">
      <div className="table-toolbar workflow-toolbar"><div><h2>Procurement pipeline</h2><p>{loading ? 'Loading organization records…' : `${cases.length} case${cases.length === 1 ? '' : 's'} · ${suppliers.length} suppliers`}</p></div><button className="button button-primary" onClick={() => setFormOpen(true)}><Plus size={15} />Create case</button></div>
      <div className="workflow-controls">
        <label className="input-search"><Search size={15} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search cases…" aria-label="Search procurement cases" /></label>
        <label className="workflow-select"><span>Status</span><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} aria-label="Filter cases by status"><option value="all">All statuses</option>{Object.entries(caseStatusLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
      </div>
      {loading ? <div className="workflow-state" role="status"><span className="spinner" />Loading procurement cases…</div>
        : error ? <div className="workflow-state error-state" role="alert"><b>Procurement cases could not be loaded</b><span>{error}</span><button className="button button-secondary" onClick={() => { setLoading(true); void refresh() }}>Retry</button></div>
          : visibleCases.length === 0 ? <div className="workflow-empty"><ClipboardCheck size={22} /><h3>{cases.length ? 'No cases match these filters' : 'Start a procurement case'}</h3><p>{cases.length ? 'Try another search or status.' : suppliers.length ? 'Create a case and associate it with one of your suppliers.' : 'Create a supplier first, then return to start a procurement case.'}</p>{!cases.length && suppliers.length > 0 && <button className="button button-secondary" onClick={() => setFormOpen(true)}><Plus size={15} />Create case</button>}{!suppliers.length && <Link className="button button-secondary" to="/suppliers">Open suppliers</Link>}</div>
            : <div className="table-scroll"><table className="workflow-table"><thead><tr><th>Case</th><th>Supplier</th><th>Category</th><th>Value</th><th>Status</th><th>Created</th></tr></thead><tbody>{visibleCases.map((item) => {
              const supplier = suppliers.find((candidate) => candidate.id === item.supplier_id)
              return <tr key={item.id}><td><Link className="workflow-primary-link" to={`/cases/${item.id}`}><span className="case-icon"><ClipboardCheck size={16} /></span><b>{item.title}</b></Link></td><td>{supplier?.name ?? 'Supplier unavailable'}</td><td>{item.category || '—'}</td><td>{item.estimated_contract_value == null ? '—' : new Intl.NumberFormat(undefined, { style: 'currency', currency: item.currency }).format(item.estimated_contract_value)}</td><td><span className={`workflow-status ${item.status === 'completed' ? 'positive' : item.status === 'on_hold' ? 'muted' : 'warning'}`}>{caseStatusLabels[item.status]}</span></td><td><time>{new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(item.created_at))}</time></td></tr>
            })}</tbody></table></div>}
      <div className="workflow-table-footer"><span>Showing {visibleCases.length} of {cases.length}</span></div>
    </section>
    <div className="feature-note"><span className="feature-icon"><ClipboardCheck size={18} /></span><div><b>Human-led decisions</b><p>Procurement status is operational workflow information only. No automatic approval or risk decision is made.</p></div></div>
    {formOpen && <CaseForm organizationId={organizationId} suppliers={suppliers} onClose={() => setFormOpen(false)} onSaved={() => { setFormOpen(false); setNotice('Procurement case created successfully.'); void refresh() }} />}
  </div>
}

function ProcurementCaseRecord({ organizationId, caseId }: { organizationId?: string; caseId: string }) {
  const [record, setRecord] = useState<ProcurementCase | null>(null)
  const [supplier, setSupplier] = useState<Supplier | null>(null)
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [formOpen, setFormOpen] = useState(false)
  const [notice, setNotice] = useState('')

  const refresh = useCallback(async () => {
    if (!organizationId) return
    try {
      const [currentCase, supplierRows] = await Promise.all([getProcurementCase(organizationId, caseId), listSuppliers(organizationId)])
      setRecord(currentCase)
      setSuppliers(supplierRows)
      setSupplier(supplierRows.find((candidate) => candidate.id === currentCase.supplier_id) ?? null)
      setError('')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to load procurement case.')
    } finally {
      setLoading(false)
    }
  }, [caseId, organizationId])

  useEffect(() => {
    let active = true
    void Promise.resolve().then(() => { if (active) void refresh() })
    return () => { active = false }
  }, [refresh])

  if (!organizationId) return <div className="workflow-state error-state" role="alert">Your organization could not be verified.</div>
  if (loading) return <div className="workflow-state" role="status"><span className="spinner" />Loading procurement case…</div>
  if (error || !record) return <section className="panel workflow-state error-state" role="alert"><b>Procurement case unavailable</b><span>{error || 'No case was found in this organization.'}</span><Link className="button button-secondary" to="/cases"><ArrowLeft size={14} />Back to cases</Link></section>

  return <div className="content-stack">
    <Link className="workflow-back" to="/cases"><ArrowLeft size={15} />Procurement cases</Link>
    {notice && <div className="form-message success workflow-notice" role="status"><span>{notice}</span><button type="button" aria-label="Dismiss notification" onClick={() => setNotice('')}><X size={14} /></button></div>}
    <section className="panel supplier-record-panel">
      <div className="supplier-record-heading"><span className="case-icon large"><ClipboardCheck size={20} /></span><div><span className="eyebrow">Procurement case</span><h2>{record.title}</h2><p>{supplier?.name ?? 'Supplier unavailable'} · Created {new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(record.created_at))}</p></div><button className="button button-secondary" onClick={() => setFormOpen(true)}>Edit case</button></div>
      <div className="supplier-record-grid"><RecordField label="Status">{caseStatusLabels[record.status]}</RecordField><RecordField label="Category">{record.category || 'Not provided'}</RecordField><RecordField label="Estimated contract value">{record.estimated_contract_value == null ? 'Not provided' : new Intl.NumberFormat(undefined, { style: 'currency', currency: record.currency }).format(record.estimated_contract_value)}</RecordField><RecordField label="Supplier">{supplier?.name ?? 'Unavailable'}</RecordField></div>
      <div className="case-description"><small>Description</small><p>{record.description || 'No description provided.'}</p></div>
    </section>
    {formOpen && <CaseForm organizationId={organizationId} suppliers={suppliers} record={record} onClose={() => setFormOpen(false)} onSaved={() => { setFormOpen(false); setNotice('Procurement case changes saved successfully.'); void refresh() }} />}
  </div>
}

function RecordField({ label, children }: { label: string; children: ReactNode }) {
  return <div><small>{label}</small><b>{children}</b></div>
}

function CaseForm({ organizationId, suppliers, record, onClose, onSaved }: {
  organizationId?: string
  suppliers: Supplier[]
  record?: ProcurementCase
  onClose: () => void
  onSaved: () => void
}) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    if (!organizationId) {
      setError('Your organization could not be verified.')
      return
    }
    const form = new FormData(event.currentTarget)
    const rawValue = String(form.get('estimated_contract_value') ?? '').trim()
    const candidate = {
      supplier_id: String(form.get('supplier_id') ?? ''),
      title: String(form.get('title') ?? ''),
      description: String(form.get('description') ?? ''),
      category: String(form.get('category') ?? '').trim() || null,
      estimated_contract_value: rawValue ? Number(rawValue) : null,
      currency: String(form.get('currency') ?? 'USD'),
      status: String(form.get('status') ?? 'draft'),
    }
    const parsed = procurementCaseInputSchema.safeParse(candidate)
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Check the case details and try again.')
      return
    }
    if (!suppliers.some((supplier) => supplier.id === parsed.data.supplier_id)) {
      setError('Choose a supplier from your organization.')
      return
    }
    setBusy(true)
    try {
      await saveProcurementCase(organizationId, parsed.data, record?.id)
      onSaved()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to save procurement case.')
    } finally {
      setBusy(false)
    }
  }

  return <div className="dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
    <section className="action-dialog workflow-dialog" role="dialog" aria-modal="true" aria-labelledby="case-form-title">
      <div className="dialog-heading"><div><span className="eyebrow">Procurement management</span><h2 id="case-form-title">{record ? 'Edit procurement case' : 'Create procurement case'}</h2></div><button type="button" className="icon-button" aria-label="Close dialog" onClick={onClose}><X size={17} /></button></div>
      {error && <div className="form-message error" role="alert">{error}</div>}
      {!suppliers.length && <div className="form-message error" role="alert">Add a supplier in this organization before creating a case.</div>}
      <form className="workflow-form" onSubmit={(event) => void submit(event)} noValidate>
        <label>Case title<input name="title" required maxLength={240} defaultValue={record?.title ?? ''} autoFocus /></label>
        <label>Supplier<select name="supplier_id" required defaultValue={record?.supplier_id ?? ''}><option value="" disabled>Select a supplier</option>{suppliers.map((supplier) => <option value={supplier.id} key={supplier.id}>{supplier.name}</option>)}</select></label>
        <label>Case description<textarea name="description" rows={3} maxLength={4000} required defaultValue={record?.description ?? ''} /></label>
        <div className="workflow-form-row"><label>Procurement category<input name="category" maxLength={120} placeholder="e.g. Technology" defaultValue={record?.category ?? ''} /></label><label>Status<select name="status" defaultValue={record?.status ?? 'draft'}><option value="draft">Draft</option><option value="in_review">In review</option><option value="completed">Completed</option><option value="on_hold">On hold</option></select></label></div>
        <div className="workflow-form-row"><label>Estimated contract value<input name="estimated_contract_value" type="number" min="0" step="0.01" defaultValue={record?.estimated_contract_value ?? ''} /></label><label>Currency code<input name="currency" maxLength={3} defaultValue={record?.currency ?? 'USD'} /></label></div>
        <div className="dialog-footer"><span>Supplier ownership is checked by organization-level database constraints.</span><button type="button" className="button button-secondary" onClick={onClose}>Cancel</button><button type="submit" className="button button-primary" disabled={busy || !suppliers.length}>{busy ? 'Saving…' : record ? 'Save changes' : 'Create case'}</button></div>
      </form>
    </section>
  </div>
}
