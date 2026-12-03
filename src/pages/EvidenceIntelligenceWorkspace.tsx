import {
  AlertTriangle, ArrowRight, Check, Clock3, ExternalLink, FileText, GitBranch,
  Info, ShieldCheck,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  classifySourceReliability,
  evaluateEvidenceIntelligence,
  type EvidenceFinding,
  type EvidenceSourceRecord,
  type EvidenceDocument,
  type ProcurementCase,
  type Supplier,
} from '../lib/evidence-intelligence'
import {
  createEvidenceDocumentUrl,
  listEvidenceClaimsForOrganization,
  listEvidenceDocuments,
} from '../services/evidence'
import { listProcurementCases, listSuppliers } from '../services/procurement'

type View = 'findings' | 'graph'
type ClaimRow = Awaited<ReturnType<typeof listEvidenceClaimsForOrganization>>[number]
type WorkspaceRows = [EvidenceDocument[], ClaimRow[], Supplier[], ProcurementCase[]]
type GraphNodeKind = 'supplier' | 'case' | 'document' | 'claim' | 'validation' | 'contradiction'
type GraphNode = {
  id: string
  kind: GraphNodeKind
  label: string
  detail: string
  x: number
  y: number
  document?: EvidenceDocument
  source?: EvidenceSourceRecord
  finding?: EvidenceFinding
}
type GraphEdge = { from: string; to: string }

const contradictionTypes = new Set([
  'legal_name_conflict',
  'registered_address_conflict',
  'registration_identifier_conflict',
  'tax_identifier_conflict',
  'certificate_expiry_conflict',
  'certificate_status_expiry_conflict',
  'financial_value_conflict',
  'delivery_performance_conflict',
])

const findingLabels: Record<string, string> = {
  certificate_expired: 'Expired certificate',
  evidence_document_expired: 'Expired document',
  certificate_status_expiry_conflict: 'Certificate status contradiction',
  legal_name_conflict: 'Legal name contradiction',
  registered_address_conflict: 'Registered address contradiction',
  registration_identifier_conflict: 'Registration identifier contradiction',
  tax_identifier_conflict: 'Tax identifier contradiction',
  certificate_expiry_conflict: 'Certificate expiry contradiction',
  financial_value_invalid: 'Financial value needs review',
  financial_value_conflict: 'Financial value contradiction',
  delivery_performance_invalid: 'Delivery value needs review',
  delivery_performance_conflict: 'Delivery performance contradiction',
  comparison_context_unavailable: 'Comparison context unavailable',
  registration_identifier_missing: 'Registration identifier not found',
  registration_identifier_unverified: 'Registration identifier unverified',
  registration_identifier_invalid_format: 'Registration identifier format needs review',
  missing_evidence: 'Required evidence missing',
  unverified_evidence: 'Evidence needs review',
}

export function EvidenceIntelligenceWorkspace({ organizationId, view }: {
  organizationId?: string
  view: View
}) {
  const [documents, setDocuments] = useState<EvidenceDocument[]>([])
  const [claims, setClaims] = useState<ClaimRow[]>([])
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [cases, setCases] = useState<ProcurementCase[]>([])
  const [loading, setLoading] = useState(() => Boolean(organizationId))
  const [error, setError] = useState('')
  const [evaluatedAt, setEvaluatedAt] = useState(() => new Date())
  const [selectedSupplierId, setSelectedSupplierId] = useState('')
  const [selectedNodeId, setSelectedNodeId] = useState('')
  const [openError, setOpenError] = useState('')

  const loadData = useCallback(async (): Promise<WorkspaceRows> => {
    if (!organizationId) throw new Error('An organization is required to load evidence intelligence.')
    return Promise.all([
      listEvidenceDocuments(organizationId),
      listEvidenceClaimsForOrganization(organizationId),
      listSuppliers(organizationId),
      listProcurementCases(organizationId),
    ])
  }, [organizationId])

  const applyRows = useCallback(([documentRows, claimRows, supplierRows, caseRows]: WorkspaceRows) => {
    setDocuments(documentRows)
    setClaims(claimRows)
    setSuppliers(supplierRows)
    setCases(caseRows)
    setError('')
    setEvaluatedAt(new Date())
  }, [])

  const loadError = useCallback((reason: unknown) => {
    setError(reason instanceof Error ? reason.message : 'Unable to load evidence intelligence.')
  }, [])

  useEffect(() => {
    if (!organizationId) return
    let active = true
    void loadData()
      .then((rows) => { if (active) applyRows(rows) })
      .catch((reason: unknown) => { if (active) loadError(reason) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [applyRows, loadData, loadError, organizationId])

  async function refresh() {
    setLoading(true)
    setError('')
    try {
      applyRows(await loadData())
    } catch (reason) {
      loadError(reason)
    } finally {
      setLoading(false)
    }
  }

  const intelligence = useMemo(() => evaluateEvidenceIntelligence(
    { documents, claims, suppliers, cases },
    { evaluatedAt },
  ), [cases, claims, documents, evaluatedAt, suppliers])

  const selectedSupplier = suppliers.find((supplier) => supplier.id === selectedSupplierId) ?? suppliers[0]
  const graph = useMemo(() => selectedSupplier
    ? makeGraph(selectedSupplier, documents, claims, cases, intelligence.findings, intelligence.sources)
    : { nodes: [], edges: [], height: 160 }, [cases, claims, documents, intelligence.findings, intelligence.sources, selectedSupplier])
  const selectedNode = graph.nodes.find((node) => node.id === selectedNodeId)

  async function openDocument(document: EvidenceDocument) {
    setOpenError('')
    const popup = window.open('', '_blank')
    if (!popup) {
      setOpenError('Allow pop-up windows to open the private source document.')
      return
    }
    popup.opener = null
    try {
      popup.location.replace(await createEvidenceDocumentUrl(document.storage_path))
    } catch (reason) {
      popup.close()
      setOpenError(reason instanceof Error ? reason.message : 'Unable to open the private source document.')
    }
  }

  if (!organizationId) {
    return <div className="workflow-state error-state" role="alert">Your organization could not be verified. Connect a workspace to inspect private evidence.</div>
  }
  if (loading) return <div className="workflow-state" role="status"><span className="spinner" />Loading organization evidence…</div>
  if (error) {
    return <div className="workflow-state error-state" role="alert">
      <b>Evidence intelligence could not be loaded</b><span>{error}</span>
      <button className="button button-secondary" onClick={() => { setLoading(true); void refresh() }}>Retry</button>
    </div>
  }

  const contradictions = intelligence.findings.filter((finding) => contradictionTypes.has(finding.type))
  const highPriority = intelligence.findings.filter((finding) => finding.severity === 'high').length
  const missingRequirements = intelligence.requirements.filter((item) => item.status === 'MISSING').length

  return <div className="content-stack evidence-intelligence">
    <nav className="intelligence-links" aria-label="Evidence intelligence sections">
      <Link to="/conflicts" aria-current={view === 'findings' ? 'page' : undefined}>Findings &amp; requirements</Link>
      <Link to="/evidence-graph" aria-current={view === 'graph' ? 'page' : undefined}>Relationship graph</Link>
      <Link to="/evidence">Evidence centre <ArrowRight size={13} /></Link>
    </nav>
    {openError && <div className="form-message error" role="alert">{openError}</div>}
    {view === 'findings'
      ? <FindingsOverview
        documents={documents}
        sources={intelligence.sources}
        findings={intelligence.findings}
        contradictions={contradictions}
        requirements={intelligence.requirements}
        suppliers={suppliers}
        cases={cases}
        highPriority={highPriority}
        missingRequirements={missingRequirements}
        evaluatedAt={intelligence.evaluatedAt}
        onOpenDocument={(document) => void openDocument(document)}
      />
      : <section className="panel graph-panel">
        <div className="panel-heading graph-heading">
          <div><h2>Evidence relationship graph</h2><p>Trace source documents, page-level claims and deterministic findings.</p></div>
          <label className="select-control graph-supplier-select">Supplier
            <select aria-label="Select supplier for graph" value={selectedSupplier?.id ?? ''} onChange={(event) => {
              setSelectedSupplierId(event.target.value)
              setSelectedNodeId('')
            }}>
              {suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
            </select>
          </label>
        </div>
        {!selectedSupplier
          ? <div className="workflow-empty"><FileText size={22} /><h3>No supplier records yet</h3><p>Create a supplier and add source documents to build its relationship graph.</p><Link className="button button-secondary" to="/suppliers">Open suppliers</Link></div>
          : graph.nodes.length <= 1
            ? <div className="workflow-empty"><GitBranch size={22} /><h3>No linked evidence yet</h3><p>This supplier has no linked documents or procurement cases to map.</p><Link className="button button-secondary" to="/evidence">Open evidence centre</Link></div>
            : <>
              <div className="graph-legend" aria-label="Node types">
                {(['supplier', 'case', 'document', 'claim', 'validation', 'contradiction'] as GraphNodeKind[]).map((kind) =>
                  <span key={kind}><i className={`graph-key ${kind}`} />{graphColumnLabel(kind)}</span>)}
              </div>
              <div className="graph-canvas-scroll">
                <svg className="evidence-graph-svg" viewBox={`0 0 1040 ${graph.height}`} role="img" aria-labelledby="graph-title graph-description">
                  <title id="graph-title">Evidence relationships for {selectedSupplier.name}</title>
                  <desc id="graph-description">Supplier, procurement case, document, claim, validation finding, and contradiction nodes are connected by their stored relationships.</desc>
                  {graph.edges.map((edge) => {
                    const from = graph.nodes.find((node) => node.id === edge.from)
                    const to = graph.nodes.find((node) => node.id === edge.to)
                    if (!from || !to) return null
                    return <line key={`${edge.from}-${edge.to}`} className="graph-edge" x1={from.x + 146} y1={from.y + 27} x2={to.x} y2={to.y + 27} />
                  })}
                  {graph.nodes.map((node) => <g
                    key={node.id}
                    className={`evidence-graph-node ${node.kind} ${selectedNodeId === node.id ? 'selected' : ''}`}
                    role="button"
                    tabIndex={0}
                    aria-label={`${graphColumnLabel(node.kind)}: ${node.label}`}
                    onClick={() => setSelectedNodeId(node.id)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault()
                        setSelectedNodeId(node.id)
                      }
                    }}
                  >
                    <title>{node.label}: {node.detail}</title>
                    <rect x={node.x} y={node.y} width="146" height="54" rx="7" />
                    <text x={node.x + 10} y={node.y + 21} className="graph-node-title">{truncate(node.label, 20)}</text>
                    <text x={node.x + 10} y={node.y + 39} className="graph-node-detail">{truncate(node.detail, 23)}</text>
                  </g>)}
                  {(['supplier', 'case', 'document', 'claim', 'validation', 'contradiction'] as GraphNodeKind[]).map((kind, index) =>
                    <text key={kind} x={[20, 190, 360, 530, 700, 870][index]} y="22" className="graph-column-title">{graphColumnLabel(kind)}</text>)}
                </svg>
              </div>
              <GraphNodeDetails node={selectedNode} documents={documents} onOpenDocument={(document) => void openDocument(document)} />
            </>}
      </section>}
  </div>
}

function FindingsOverview({
  documents, sources, findings, contradictions, requirements, suppliers, cases, highPriority, missingRequirements, evaluatedAt, onOpenDocument,
}: {
  documents: EvidenceDocument[]
  sources: EvidenceSourceRecord[]
  findings: EvidenceFinding[]
  contradictions: EvidenceFinding[]
  requirements: ReturnType<typeof evaluateEvidenceIntelligence>['requirements']
  suppliers: Supplier[]
  cases: ProcurementCase[]
  highPriority: number
  missingRequirements: number
  evaluatedAt: string
  onOpenDocument: (document: EvidenceDocument) => void
}) {
  return <>
    <section className="intelligence-metrics" aria-label="Evidence intelligence summary">
      <IntelligenceMetric label="Source documents" value={documents.length} detail="Organization-scoped" icon={<FileText size={17} />} />
      <IntelligenceMetric label="Review findings" value={findings.length} detail="Deterministic checks" icon={<Info size={17} />} />
      <IntelligenceMetric label="Contradictions" value={contradictions.length} detail="Human review required" icon={<GitBranch size={17} />} />
      <IntelligenceMetric label="High priority" value={highPriority} detail="Not a risk score" icon={<AlertTriangle size={17} />} />
      <IntelligenceMetric label="Missing requirements" value={missingRequirements} detail="By procurement category" icon={<Clock3 size={17} />} />
    </section>

    <section className="panel intelligence-panel">
      <div className="panel-heading"><div><h2>Mandatory evidence checklist</h2><p>Requirements are selected by procurement category. A submission is not proof of independent verification.</p></div><Link className="text-button" to="/cases">Review cases <ArrowRight size={14} /></Link></div>
      {requirements.length
        ? <div className="intelligence-table-scroll"><table className="intelligence-table"><thead><tr><th>Requirement</th><th>Supplier / case</th><th>Category</th><th>Status</th></tr></thead><tbody>
          {requirements.map((item) => <tr key={item.id}>
            <td><b>{item.label}</b></td>
            <td>{item.supplierName}{item.procurementCaseTitle ? <small>{item.procurementCaseTitle}</small> : null}</td>
            <td>{item.category}</td>
            <td><span className={`requirement-status ${item.status.toLowerCase()}`}>{item.status}</span></td>
          </tr>)}
        </tbody></table></div>
        : <div className="workflow-empty compact-empty"><Check size={18} /><p>Add a supplier or procurement case to start a category-based evidence checklist.</p></div>}
    </section>

    <section className="panel intelligence-panel">
      <div className="panel-heading"><div><h2>Validation findings</h2><p>Evaluated {formatTimestamp(evaluatedAt)} · Original source claims remain unchanged</p></div><span className="source-category system-derived">SYSTEM DERIVED</span></div>
      {findings.length
        ? <div className="finding-list">{findings.map((finding) =>
          <FindingCard key={finding.id} finding={finding} documents={documents} onOpenDocument={onOpenDocument} />)}</div>
        : <div className="workflow-empty compact-empty"><Check size={18} /><p>No findings from the current deterministic checks. This is not a supplier approval or authenticity assessment.</p></div>}
    </section>

    <section className="panel intelligence-panel">
      <div className="panel-heading"><div><h2>Source reliability</h2><p>Source category and extraction confidence are separate signals.</p></div><Link className="text-button" to="/evidence">Inspect evidence <ArrowRight size={14} /></Link></div>
      {documents.length
        ? <div className="intelligence-table-scroll"><table className="intelligence-table source-table"><thead><tr><th>Document</th><th>Supplier</th><th>Source category</th><th>Extraction</th><th>Claims</th></tr></thead><tbody>
          {documents.map((document) => {
            const documentSources = sources.filter((source) => source.documentId === document.id && source.value !== null)
            const reliability = classifySourceReliability(document, documentSources[0]?.claimKey)
            const averageConfidence = documentSources.filter((source) => source.extractionConfidence !== null)
            const confidence = averageConfidence.length
              ? Math.round(averageConfidence.reduce((sum, source) => sum + (source.extractionConfidence ?? 0), 0) / averageConfidence.length * 100)
              : null
            return <tr key={document.id}>
              <td><button className="source-document-button" onClick={() => onOpenDocument(document)}>{document.file_name}<ExternalLink size={12} /></button></td>
              <td>{suppliers.find((supplier) => supplier.id === (
                document.supplier_id ?? cases.find((item) => item.id === document.procurement_case_id)?.supplier_id
              ))?.name ?? '—'}</td>
              <td><SourceCategory category={reliability} /></td>
              <td>{confidence === null ? 'Not available' : `${confidence}%`} <small>extraction confidence</small></td>
              <td>{documentSources.length}</td>
            </tr>
          })}
        </tbody></table></div>
        : <div className="workflow-empty compact-empty"><FileText size={18} /><p>Source classifications will appear when documents are uploaded.</p></div>}
      <p className="source-reliability-note"><ShieldCheck size={14} /> No current evidence source is labelled independently verified. Confidence describes extraction only.</p>
    </section>
  </>
}

function IntelligenceMetric({ label, value, detail, icon }: { label: string; value: number; detail: string; icon: ReactNode }) {
  return <article className="intelligence-metric"><span className="intelligence-metric-icon">{icon}</span><div><span>{label}</span><b>{value}</b><small>{detail}</small></div></article>
}

function FindingCard({ finding, documents, onOpenDocument }: {
  finding: EvidenceFinding
  documents: EvidenceDocument[]
  onOpenDocument: (document: EvidenceDocument) => void
}) {
  const relatedDocuments = documents.filter((document) => finding.relatedDocumentIds.includes(document.id))
  return <article className={`finding-card ${finding.severity}`}>
    <div className={`severity-mark ${finding.severity}`}><AlertTriangle size={15} /></div>
    <div className="finding-main">
      <div className="finding-card-heading"><b>{findingLabels[finding.type] ?? humanize(finding.type)}</b><span className={`requirement-status ${finding.status.toLowerCase()}`}>{finding.status}</span></div>
      <p>{finding.description}</p>
      <span className="finding-context">{finding.supplierName} {finding.procurementCaseId ? '· Case-linked' : ''} · {finding.relatedClaimIds.length} claim{finding.relatedClaimIds.length === 1 ? '' : 's'} · {finding.relatedDocumentIds.length} document{finding.relatedDocumentIds.length === 1 ? '' : 's'}</span>
      <details className="finding-detail">
        <summary>Why this was flagged and source evidence</summary>
        <p>{finding.explanation}</p>
        <p><b>Suggested human action:</b> {finding.suggestedAction}</p>
        {finding.sourceEvidence.length
          ? <div className="finding-source-list">{finding.sourceEvidence.map((source) => {
            const document = documents.find((item) => item.id === source.documentId)
            return <blockquote key={source.claimId}>
              <b>{document?.file_name ?? 'Source document'} · {source.claimKey.replaceAll('_', ' ')} · Page {source.pageNumber ?? '—'}</b>
              <span>Claimed value: {source.value ?? 'Not found in document'} · Source: {source.reliability.replaceAll('_', ' ')}</span>
              {source.sourceQuote ? <q>{source.sourceQuote}</q> : <q>No supporting text was extracted for this field.</q>}
              {document && <button className="text-button" onClick={() => onOpenDocument(document)}>Open original <ExternalLink size={12} /></button>}
            </blockquote>
          })}</div>
          : <p>No source-backed claim was available for this finding.</p>}
        {relatedDocuments.filter((document) => !finding.sourceEvidence.some((source) => source.documentId === document.id)).map((document) =>
          <button key={document.id} className="text-button" onClick={() => onOpenDocument(document)}>Open {document.file_name} <ExternalLink size={12} /></button>)}
      </details>
    </div>
  </article>
}

function SourceCategory({ category }: { category: string }) {
  return <span className={`source-category ${category.toLowerCase().replaceAll('_', '-')}`}>{category.replaceAll('_', ' ')}</span>
}

function GraphNodeDetails({ node, documents, onOpenDocument }: {
  node?: GraphNode
  documents: EvidenceDocument[]
  onOpenDocument: (document: EvidenceDocument) => void
}) {
  if (!node) return <div className="graph-node-details"><Info size={16} /><span>Select a graph node to inspect its evidence and relationships.</span></div>
  const document = node.document ?? documents.find((item) => item.id === node.source?.documentId)
  const findingDocuments = node.finding
    ? documents.filter((item) => node.finding?.relatedDocumentIds.includes(item.id))
    : []
  return <div className="graph-node-details">
    <div><span className={`graph-key ${node.kind}`} /><b>{graphColumnLabel(node.kind)} · {node.label}</b><p>{node.detail}</p></div>
    {node.source && <div className="graph-source-detail"><span>Page {node.source.pageNumber ?? '—'} · extraction confidence {formatConfidence(node.source.extractionConfidence)}</span>
      {node.source.sourceQuote && <blockquote>“{node.source.sourceQuote}”</blockquote>}
      <SourceCategory category={node.source.reliability} />
    </div>}
    {node.finding && <div className="graph-source-detail">
      <b>{node.finding.explanation}</b><p>{node.finding.suggestedAction}</p>
      {node.finding.sourceEvidence.map((source) => {
        const sourceDocument = documents.find((item) => item.id === source.documentId)
        return <blockquote key={source.claimId}>
          <b>{sourceDocument?.file_name ?? 'Source document'} · Page {source.pageNumber ?? '—'}</b>
          <span>{source.claimKey.replaceAll('_', ' ')}: {source.value ?? 'Not found'}</span>
          {source.sourceQuote && <q>{source.sourceQuote}</q>}
          {sourceDocument && <button className="text-button" onClick={() => onOpenDocument(sourceDocument)}>Open source <ExternalLink size={12} /></button>}
        </blockquote>
      })}
      {findingDocuments.filter((item) => !node.finding?.sourceEvidence.some((source) => source.documentId === item.id)).map((item) =>
        <button key={item.id} className="text-button" onClick={() => onOpenDocument(item)}>Open {item.file_name} <ExternalLink size={12} /></button>)}
    </div>}
    {document && <button className="button button-secondary" onClick={() => onOpenDocument(document)}>Open source document <ExternalLink size={13} /></button>}
  </div>
}

function makeGraph(
  supplier: Supplier,
  documents: EvidenceDocument[],
  claims: ClaimRow[],
  cases: ProcurementCase[],
  findings: EvidenceFinding[],
  sources: EvidenceSourceRecord[],
): { nodes: GraphNode[]; edges: GraphEdge[]; height: number } {
  const supplierCases = cases.filter((item) => item.supplier_id === supplier.id)
  const caseIds = new Set(supplierCases.map((item) => item.id))
  const supplierDocuments = documents.filter((document) =>
    document.supplier_id === supplier.id || (document.procurement_case_id !== null && caseIds.has(document.procurement_case_id)))
  const documentIds = new Set(supplierDocuments.map((document) => document.id))
  const supplierClaims = claims.filter((claim) => documentIds.has(claim.evidence_document_id))
  const supplierSources = sources.filter((source) => documentIds.has(source.documentId))
  const supplierFindings = findings.filter((finding) => finding.supplierId === supplier.id)
  const columns: Record<GraphNodeKind, GraphNode[]> = {
    supplier: [{ id: `supplier:${supplier.id}`, kind: 'supplier', label: supplier.name, detail: 'Organization supplier record', x: 20, y: 58 }],
    case: supplierCases.map((item, index) => ({ id: `case:${item.id}`, kind: 'case', label: item.title, detail: item.category ?? 'Category not specified', x: 190, y: 58 + index * 76 })),
    document: supplierDocuments.map((item, index) => ({ id: `document:${item.id}`, kind: 'document', label: item.file_name, detail: item.extraction_status.replaceAll('_', ' '), x: 360, y: 58 + index * 76, document: item })),
    claim: supplierClaims.map((claim, index) => {
      const source = supplierSources.find((item) => item.claimId === claim.id)
      const value = source?.value ?? 'Not found in document'
      return { id: `claim:${claim.id}`, kind: 'claim', label: claim.claim_key.replaceAll('_', ' '), detail: `Page ${claim.page_number ?? '—'} · ${value}`, x: 530, y: 58 + index * 76, source }
    }),
    validation: supplierFindings.filter((finding) => !contradictionTypes.has(finding.type)).map((finding, index) => ({
      id: `validation:${finding.id}`, kind: 'validation', label: findingLabels[finding.type] ?? humanize(finding.type), detail: finding.severity.toUpperCase(), x: 700, y: 58 + index * 76, finding,
    })),
    contradiction: supplierFindings.filter((finding) => contradictionTypes.has(finding.type)).map((finding, index) => ({
      id: `contradiction:${finding.id}`, kind: 'contradiction', label: findingLabels[finding.type] ?? humanize(finding.type), detail: `${finding.severity.toUpperCase()} · ${finding.relatedClaimIds.length} claims`, x: 870, y: 58 + index * 76, finding,
    })),
  }
  const nodes = Object.values(columns).flat()
  const edges: GraphEdge[] = []
  for (const procurementCase of supplierCases) edges.push({ from: `supplier:${supplier.id}`, to: `case:${procurementCase.id}` })
  for (const document of supplierDocuments) {
    if (document.procurement_case_id && caseIds.has(document.procurement_case_id)) {
      edges.push({ from: `case:${document.procurement_case_id}`, to: `document:${document.id}` })
    } else {
      edges.push({ from: `supplier:${supplier.id}`, to: `document:${document.id}` })
    }
  }
  for (const claim of supplierClaims) edges.push({ from: `document:${claim.evidence_document_id}`, to: `claim:${claim.id}` })
  for (const finding of supplierFindings) {
    const targetKind = contradictionTypes.has(finding.type) ? 'contradiction' : 'validation'
    const target = `${targetKind}:${finding.id}`
    if (finding.relatedClaimIds.length) {
      for (const claimId of finding.relatedClaimIds) edges.push({ from: `claim:${claimId}`, to: target })
    } else if (finding.relatedDocumentIds.length) {
      for (const documentId of finding.relatedDocumentIds) edges.push({ from: `document:${documentId}`, to: target })
    } else {
      const caseId = finding.procurementCaseId
      edges.push({ from: caseId && caseIds.has(caseId) ? `case:${caseId}` : `supplier:${supplier.id}`, to: target })
    }
  }
  const maxRows = Math.max(1, ...Object.values(columns).map((items) => items.length))
  return { nodes, edges, height: 58 + maxRows * 76 + 28 }
}

function graphColumnLabel(kind: GraphNodeKind): string {
  const labels: Record<GraphNodeKind, string> = {
    supplier: 'Supplier',
    case: 'Case',
    document: 'Documents',
    claim: 'Claims',
    validation: 'Findings',
    contradiction: 'Contradictions',
  }
  return labels[kind]
}

function truncate(value: string, limit: number): string {
  return value.length > limit ? `${value.slice(0, limit - 1)}…` : value
}

function humanize(value: string): string {
  return value.replaceAll('_', ' ').replace(/\b[a-z]/g, (letter) => letter.toUpperCase())
}

function formatTimestamp(value: string): string {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
}

function formatConfidence(value: number | null): string {
  return value === null ? 'not provided (not verification)' : `${Math.round(value * 100)}% (not verification)`
}
