import { AlertTriangle, ArrowUpRight, Check, FileText, RefreshCw, ShieldCheck } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { expectedHumanStatus, humanDecisionStatuses } from '../lib/human-review'
import { parseRiskAssessment } from '../lib/risk-engine'
import {
  listHumanDecisions,
  listRiskAssessments,
  recordHumanDecision,
  runRiskAssessment,
  type HumanDecisionRow,
  type RiskAssessmentRow,
} from '../services/decision-workflow'
import { createEvidenceDocumentUrl } from '../services/evidence'
import { listProcurementCases } from '../services/procurement'
import type { Database } from '../types/database'

type ProcurementCase = Database['public']['Tables']['procurement_cases']['Row']

function humanStatusLabel(status: HumanDecisionRow['status']): string {
  return status.replaceAll('_', ' ')
}

export function DecisionWorkspace({ organizationId, role }: {
  organizationId?: string
  role?: string
}) {
  const [cases, setCases] = useState<ProcurementCase[] | null>(null)
  const [assessments, setAssessments] = useState<RiskAssessmentRow[] | null>(null)
  const [decisions, setDecisions] = useState<Record<string, HumanDecisionRow[]>>({})
  const [selectedCaseId, setSelectedCaseId] = useState('')
  const [selectedAssessmentId, setSelectedAssessmentId] = useState('')
  const [selectedStatus, setSelectedStatus] = useState<HumanDecisionRow['status']>('PENDING_REVIEW')
  const [notes, setNotes] = useState('')
  const [overrideReason, setOverrideReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [sourceError, setSourceError] = useState('')
  const caseRows = useMemo(() => cases ?? [], [cases])
  const assessmentRows = useMemo(() => assessments ?? [], [assessments])
  const loading = cases === null && !error

  const refresh = useCallback(async () => {
    if (!organizationId) return
    const [caseRows, assessmentRows] = await Promise.all([
      listProcurementCases(organizationId),
      listRiskAssessments(organizationId),
    ])
    const decisionRows = await Promise.all(assessmentRows.map(async (assessment) => [
      assessment.id,
      await listHumanDecisions(organizationId, assessment.id),
    ] as const))
    setCases(caseRows)
    setAssessments(assessmentRows)
    setDecisions(Object.fromEntries(decisionRows))
    setSelectedCaseId((current) => caseRows.some((item) => item.id === current) ? current : caseRows[0]?.id ?? '')
    setSelectedAssessmentId((current) => assessmentRows.some((item) => item.id === current)
      ? current
      : assessmentRows[0]?.id ?? '')
    setError('')
  }, [organizationId])

  useEffect(() => {
    let active = true
    if (!organizationId) return
    void Promise.resolve().then(refresh)
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : 'Unable to load decision records.')
      })
    return () => { active = false }
  }, [organizationId, refresh])

  const selectedAssessment = assessmentRows.find((assessment) => assessment.id === selectedAssessmentId)
  const parsedAssessment = useMemo(() => {
    if (!selectedAssessment) return null
    try {
      return parseRiskAssessment(selectedAssessment.assessment_snapshot)
    } catch {
      return null
    }
  }, [selectedAssessment])
  const history = useMemo(() => assessmentRows.map((assessment) => {
    try {
      return { assessment, result: parseRiskAssessment(assessment.assessment_snapshot) }
    } catch {
      return { assessment, result: null }
    }
  }), [assessmentRows])
  const assessmentDecisions = selectedAssessment ? decisions[selectedAssessment.id] ?? [] : []
  const latestDecision = assessmentDecisions[0]
  const canReview = ['owner', 'admin', 'analyst'].includes(role ?? '')
  const requiresOverrideReason = parsedAssessment !== null &&
    selectedStatus !== expectedHumanStatus(parsedAssessment.recommendation)

  async function assessCase() {
    if (!selectedCaseId) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = await runRiskAssessment(selectedCaseId)
      await refresh()
      setSelectedAssessmentId(result.assessmentId)
      setSelectedStatus(expectedHumanStatus(result.assessment.recommendation))
      setNotice('A server-calculated assessment was saved with its policy and evidence snapshot.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to assess this procurement case.')
    } finally {
      setBusy(false)
    }
  }

  async function submitReview() {
    if (!organizationId || !selectedAssessment || !parsedAssessment) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await recordHumanDecision({
        organizationId,
        assessmentId: selectedAssessment.id,
        status: selectedStatus,
        notes,
        ...(requiresOverrideReason ? { overrideReason } : {}),
      })
      await refresh()
      setNotes('')
      setOverrideReason('')
      setNotice('Your review was recorded separately from the original recommendation.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to record the reviewer decision.')
    } finally {
      setBusy(false)
    }
  }

  async function openEvidence(documentId: string) {
    setSourceError('')
    let popup: Window | null = null
    try {
      const document = selectedAssessment?.evidence_snapshot
      if (!document || typeof document !== 'object' || Array.isArray(document)) {
        throw new Error('The saved evidence snapshot is unavailable.')
      }
      const documents = document.documents
      if (!Array.isArray(documents)) throw new Error('The saved source document is unavailable.')
      const source = documents.find((item) => item && typeof item === 'object' && !Array.isArray(item) &&
        'id' in item && item.id === documentId)
      if (!source || typeof source !== 'object' || !('storage_path' in source) || typeof source.storage_path !== 'string') {
        throw new Error('The source document is not available for secure viewing.')
      }
      popup = window.open('', '_blank')
      if (!popup) throw new Error('Allow pop-up windows to open the private source document.')
      popup.opener = null
      popup.location.replace(await createEvidenceDocumentUrl(source.storage_path))
    } catch (reason) {
      popup?.close()
      setSourceError(reason instanceof Error ? reason.message : 'Unable to open the source document.')
    }
  }

  if (!organizationId) {
    return <div className="workflow-state error-state" role="alert">Your organization could not be verified.</div>
  }
  if (loading) return <div className="workflow-state" role="status"><span className="spinner" />Loading organization decisions…</div>

  const selectedCase = caseRows.find((item) => item.id === selectedCaseId)
  const assessmentCaseName = selectedAssessment
    ? caseRows.find((item) => item.id === selectedAssessment.procurement_case_id)?.title ?? 'Historical case'
    : ''

  return <div className="content-stack decision-workspace">
    {notice && <div className="form-message success" role="status"><Check size={15} />{notice}</div>}
    {error && <div className="form-message error" role="alert"><AlertTriangle size={15} />{error}</div>}
    <section className="panel decision-run-panel">
      <div className="panel-heading">
        <div><h2>Assess a procurement case</h2><p>The server evaluates current evidence against an active, versioned organization policy.</p></div>
        <ShieldCheck size={19} aria-hidden="true" />
      </div>
      {caseRows.length === 0
        ? <div className="workflow-empty"><h3>No procurement cases yet</h3><p>Create a case before running a risk assessment.</p><Link className="button button-secondary" to="/cases">Open procurement cases</Link></div>
        : <div className="decision-run-controls">
          <label className="workflow-select"><span>Procurement case</span>
            <select value={selectedCaseId} onChange={(event) => setSelectedCaseId(event.target.value)}>
              {caseRows.map((item) => <option value={item.id} key={item.id}>{item.title} · {item.category || 'General'}</option>)}
            </select>
          </label>
          <button className="button button-primary" type="button" disabled={busy || !canReview} onClick={() => void assessCase()}>
            <RefreshCw size={15} />{busy ? 'Working…' : 'Run assessment'}
          </button>
          {!canReview && <span className="decision-readonly-note">Your role can view decisions but cannot run or record reviews.</span>}
        </div>}
      {selectedCase && <p className="decision-context">Case supplier: <b>{selectedCase.supplier_id}</b> · Case category: <b>{selectedCase.category || 'General'}</b></p>}
    </section>

    {assessmentRows.length > 0 && <section className="panel decision-history-panel">
      <div className="panel-heading"><div><h2>Assessment history</h2><p>Saved snapshots retain their original evidence and policy version.</p></div></div>
      <div className="decision-history-list">
        {history.map(({ assessment, result }) => <button type="button" key={assessment.id}
            className={`decision-history-item ${assessment.id === selectedAssessmentId ? 'selected' : ''}`}
            onClick={() => {
              setSelectedAssessmentId(assessment.id)
              if (result) setSelectedStatus(expectedHumanStatus(result.recommendation))
            }}>
            <span className={`risk-pill ${(result?.riskCategory ?? 'high').toLowerCase()}`}><i />
              {result ? `${result.riskScore} · ${result.recommendation}` : 'Invalid snapshot'}</span>
            <span><b>{caseRows.find((item) => item.id === assessment.procurement_case_id)?.title ?? 'Historical case'}</b>
              <small>Policy v{assessment.policy_version} · {new Date(assessment.assessed_at).toLocaleString()}</small></span>
            <ArrowUpRight size={15} aria-hidden="true" />
          </button>)}
      </div>
    </section>}

    {selectedAssessment && !parsedAssessment &&
      <div className="form-message error" role="alert">This stored assessment snapshot is invalid and cannot be reviewed or edited.</div>}

    {selectedAssessment && parsedAssessment && <>
      <section className="panel assessment-summary-panel">
        <div className="assessment-score-block">
          <span className={`assessment-score ${parsedAssessment.riskCategory.toLowerCase()}`}>{parsedAssessment.riskScore}</span>
          <span>Risk score · {parsedAssessment.riskCategory}</span>
        </div>
        <div className="assessment-summary-copy">
          <span className="eyebrow">Saved assessment · Policy v{selectedAssessment.policy_version}</span>
          <h2>{assessmentCaseName}</h2>
          <p>Recommendation: <b className={`recommendation-label ${parsedAssessment.recommendation.toLowerCase()}`}>{parsedAssessment.recommendation}</b>
            <span> · </span>Calculated {new Date(parsedAssessment.calculatedAt).toLocaleString()}</p>
          <p className="assessment-human-note">Recommendation only. No supplier or case was automatically approved.</p>
        </div>
      </section>

      {parsedAssessment.hardStops.length > 0 && <section className="hard-stop-panel" role="alert">
        <AlertTriangle size={18} />
        <div><b>Hard stop · HOLD is required by policy</b>
          {parsedAssessment.hardStops.map((hardStop) => <p key={hardStop}>{hardStop}</p>)}</div>
      </section>}

      <section className="panel risk-breakdown-panel">
        <div className="panel-heading"><div><h2>Explainable risk breakdown</h2><p>Every contribution is linked to a policy trigger and its source evidence.</p></div></div>
        {parsedAssessment.factors.length === 0
          ? <div className="workflow-empty"><Check size={19} /><h3>No configured risk factors were triggered</h3><p>The current result is based on the saved policy and evidence snapshot.</p></div>
          : <div className="risk-factor-list">
            {parsedAssessment.factors.map((factor) => <article className="risk-factor-card" key={factor.id}>
              <div className="risk-factor-heading">
                <span className={`factor-severity ${factor.hardStop ? 'hard-stop' : factor.contribution >= 20 ? 'high' : 'moderate'}`} />
                <div><h3>{factor.label}</h3><p>{factor.explanation}</p></div>
                <b className="factor-points">+{factor.contribution}</b>
              </div>
              <div className="risk-factor-meta"><span>Policy rule: {factor.ruleId}</span>
                {factor.hardStop && <span className="hard-stop-tag">Hard stop</span>}</div>
              {factor.evidence.length > 0
                ? <ul className="risk-evidence-list">{factor.evidence.map((source) => <li key={`${source.documentId}:${source.claimId}:${source.pageNumber}`}>
                  <FileText size={14} /><span><b>{source.documentName || 'Source document'}</b>
                    {source.pageNumber ? <small>Page {source.pageNumber}</small> : null}
                    {source.quote && <q>{source.quote}</q>}</span>
                  <button type="button" className="text-button" onClick={() => void openEvidence(source.documentId)}>Open source</button>
                </li>)}</ul>
                : <p className="no-linked-evidence">No source page was attached to this policy trigger.</p>}
            </article>)}
          </div>}
      </section>

      <section className="panel human-review-panel">
        <div className="panel-heading"><div><h2>Human review</h2><p>The reviewer outcome is recorded separately and cannot rewrite the original assessment.</p></div></div>
        {latestDecision && <div className={`human-decision-banner ${latestDecision.status === expectedHumanStatus(parsedAssessment.recommendation) ? '' : 'overridden'}`}>
          <div><span className="eyebrow">Latest human decision</span><b>{humanStatusLabel(latestDecision.status)}</b>
            <small>Reviewer {latestDecision.reviewer_id} · {new Date(latestDecision.decided_at).toLocaleString()}</small></div>
          {latestDecision.status !== expectedHumanStatus(parsedAssessment.recommendation) &&
            <span className="override-indicator"><AlertTriangle size={14} />Differs from recommendation</span>}
          {latestDecision.override_reason && <p><b>Override reason:</b> {latestDecision.override_reason}</p>}
          <p><b>Review notes:</b> {latestDecision.notes}</p>
        </div>}
        {canReview
          ? <div className="review-form">
            <label className="workflow-select"><span>Human decision</span>
              <select value={selectedStatus} onChange={(event) => setSelectedStatus(event.target.value as HumanDecisionRow['status'])}>
                {humanDecisionStatuses.map((status) => <option key={status} value={status}>{humanStatusLabel(status)}</option>)}
              </select>
            </label>
            {requiresOverrideReason && <label className="review-field">Reason for differing from recommendation
              <textarea value={overrideReason} onChange={(event) => setOverrideReason(event.target.value)} required maxLength={2000} />
            </label>}
            <label className="review-field">Mandatory reviewer notes
              <textarea value={notes} onChange={(event) => setNotes(event.target.value)} required maxLength={2000} />
            </label>
            <button type="button" className="button button-primary" disabled={busy || !notes.trim() || (requiresOverrideReason && !overrideReason.trim())}
              onClick={() => void submitReview()}>{busy ? 'Saving…' : 'Record human decision'}</button>
          </div>
          : <p className="decision-readonly-note">Your organization role is read-only for human decisions.</p>}
      </section>
    </>}
    {sourceError && <div className="form-message error" role="alert">{sourceError}</div>}
  </div>
}
