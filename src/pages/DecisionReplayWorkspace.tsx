import { AlertTriangle, FileText, History, ShieldCheck } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { buildDecisionReplayView, type DecisionReplayView } from '../lib/decision-replay'
import {
  listRiskAssessmentsPage,
  loadDecisionReplay,
  type RiskAssessmentRow,
} from '../services/decision-workflow'

const historyPageSize = 50

export function DecisionReplayWorkspace({ organizationId }: { organizationId?: string }) {
  const [assessments, setAssessments] = useState<RiskAssessmentRow[]>([])
  const [totalCount, setTotalCount] = useState(0)
  const [selectedId, setSelectedId] = useState('')
  const [replayResult, setReplayResult] = useState<{
    assessmentId: string
    replay: DecisionReplayView | null
    error: string | null
  } | null>(null)
  const [loadingHistory, setLoadingHistory] = useState(Boolean(organizationId))
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    if (!organizationId) return
    void listRiskAssessmentsPage(organizationId, 0, historyPageSize)
      .then(({ assessments: rows, totalCount: count }) => {
        if (!active) return
        setAssessments(rows)
        setTotalCount(count)
        setSelectedId(rows[0]?.id ?? '')
      })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : 'Unable to load assessment history.')
      })
      .finally(() => {
        if (active) setLoadingHistory(false)
      })
    return () => { active = false }
  }, [organizationId])

  useEffect(() => {
    let active = true
    if (!organizationId || !selectedId) return
    void loadDecisionReplay(organizationId, selectedId)
      .then((records) => {
        if (!active) return
        if (!records) {
          setReplayResult({
            assessmentId: selectedId,
            replay: null,
            error: 'The selected assessment is unavailable in this organization.',
          })
          return
        }
        setReplayResult({
          assessmentId: selectedId,
          replay: buildDecisionReplayView({ organizationId, ...records }),
          error: null,
        })
      })
      .catch((reason: unknown) => {
        if (!active) return
        setReplayResult({
          assessmentId: selectedId,
          replay: null,
          error: reason instanceof Error ? reason.message : 'Unable to replay this assessment.',
        })
      })
    return () => { active = false }
  }, [organizationId, selectedId])

  const loadMore = useCallback(async () => {
    if (!organizationId || loadingMore || assessments.length >= totalCount) return
    setLoadingMore(true)
    setError('')
    try {
      const page = await listRiskAssessmentsPage(organizationId, assessments.length, historyPageSize)
      setAssessments((current) => {
        const knownIds = new Set(current.map((assessment) => assessment.id))
        return [...current, ...page.assessments.filter((assessment) => !knownIds.has(assessment.id))]
      })
      setTotalCount(page.totalCount)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to load older assessments.')
    } finally {
      setLoadingMore(false)
    }
  }, [assessments, loadingMore, organizationId, totalCount])

  if (!organizationId) {
    return <div className="workflow-state error-state" role="alert">Your organization could not be verified.</div>
  }
  if (loadingHistory) {
    return <div className="workflow-state" role="status"><span className="spinner" />Loading organization assessment history…</div>
  }

  const currentReplayResult = replayResult?.assessmentId === selectedId ? replayResult : null
  const loadingReplay = Boolean(selectedId && !currentReplayResult)

  return <div className="content-stack decision-replay-workspace">
    <div className="hypothetical-banner">
      <History size={18} />
      <div><b>Read-only historical replay</b>
        <p>Replay displays the stored assessment, policy and evidence snapshots. It does not load current evidence, recalculate scores, or write decisions or audit events.</p>
      </div>
    </div>
    {error && <div className="form-message error" role="alert"><AlertTriangle size={15} />{error}</div>}
    <section className="panel replay-selection-panel">
      <div className="panel-heading"><div><h2>Assessment history</h2>
        <p>{assessments.length} of {totalCount} organization assessments loaded.</p></div><ShieldCheck size={19} aria-hidden="true" /></div>
      {assessments.length === 0
        ? <div className="workflow-empty"><h3>No saved assessments</h3><p>Replay is available after a server-calculated assessment has been saved.</p></div>
        : <label className="workflow-select"><span>Historical assessment</span>
          <select value={selectedId} onChange={(event) => {
            setError('')
            setSelectedId(event.target.value)
          }}>
            {assessments.map((assessment) => <option value={assessment.id} key={assessment.id}>
              {assessment.assessed_at} · {assessment.recommendation} · score {assessment.risk_score} · policy v{assessment.policy_version}
            </option>)}
          </select>
        </label>}
      {assessments.length < totalCount && <button className="button button-secondary" type="button"
        disabled={loadingMore} onClick={() => void loadMore()}>
        {loadingMore ? 'Loading…' : 'Load older assessments'}
      </button>}
    </section>

    {currentReplayResult?.error && <div className="form-message error" role="alert"><AlertTriangle size={15} />{currentReplayResult.error}</div>}
    {loadingReplay && <div className="workflow-state" role="status"><span className="spinner" />Loading stored replay records…</div>}
    {currentReplayResult?.replay && <ReplayDetails replay={currentReplayResult.replay} />}
  </div>
}

function ReplayDetails({ replay }: { replay: DecisionReplayView }) {
  const { assessment } = replay
  const original = replay.originalAssessment

  return <div className="content-stack replay-details">
    {replay.warnings.map((warning) => <div className="form-message error" role="status" key={warning}>
      <AlertTriangle size={15} />{warning}
    </div>)}

    <section className="panel assessment-summary-panel">
      <div className="assessment-score-block">
        <span className={`assessment-score ${assessment.risk_category.toLowerCase()}`}>{assessment.risk_score}</span>
        <span>Stored score · {assessment.risk_category}</span>
      </div>
      <div className="assessment-summary-copy">
        <span className="eyebrow">Original assessment · policy v{assessment.policy_version}</span>
        <h2>{replay.caseTitle ?? 'Case title not captured'}</h2>
        <p>Recommendation: <b className={`recommendation-label ${assessment.recommendation.toLowerCase()}`}>{assessment.recommendation}</b></p>
        <p>Case ID: {assessment.procurement_case_id} · Supplier: {replay.supplierName ?? 'Name not captured'}
          {replay.caseCategory ? ` · ${replay.caseCategory}` : ''}</p>
        <p>Assessed at <time dateTime={assessment.assessed_at}>{assessment.assessed_at}</time></p>
        {!original && <p className="decision-readonly-note">The assessment snapshot is incomplete; the score and recommendation above are the values stored on the historical assessment record.</p>}
      </div>
    </section>

    {original?.hardStops.length ? <section className="hard-stop-panel" role="status">
      <AlertTriangle size={18} /><div><b>Recorded policy hard stops</b>
        {original.hardStops.map((hardStop) => <p key={hardStop}>{hardStop}</p>)}</div>
    </section> : null}

    <section className="panel risk-breakdown-panel">
      <div className="panel-heading"><div><h2>Original risk breakdown</h2>
        <p>Displayed from the saved assessment snapshot; no scoring rules were rerun.</p></div></div>
      {replay.factors === null
        ? <p className="decision-readonly-note">No stored risk breakdown is available.</p>
        : replay.factors.length === 0
          ? <p>No risk factors were recorded for this assessment.</p>
          : <ul className="replay-factor-list">{replay.factors.map((factor, index) => {
            const details = jsonRecord(factor)
            const label = jsonString(details?.label) ?? jsonString(details?.ruleId) ?? `Recorded factor ${index + 1}`
            const contribution = jsonNumber(details?.contribution)
            return <li key={`${label}:${index}`}><b>{label}</b>
              {contribution !== null && <span> +{contribution}</span>}
              <details><summary>Stored factor details</summary><pre>{JSON.stringify(factor, null, 2)}</pre></details>
            </li>
          })}</ul>}
    </section>

    <section className="panel replay-policy-panel">
      <div className="panel-heading"><div><h2>Policy version used</h2>
        <p>Policy identity comes from the assessment record; the definition below is its stored snapshot.</p></div></div>
      <p>Policy ID: {assessment.policy_id} · Version: {assessment.policy_version}</p>
      {replay.policy
        ? <><p><b>{replay.policy.name}</b> · {replay.policy.category} · Effective {replay.policy.effectiveDate}</p>
          <p>Thresholds: approve through {replay.policy.thresholds.approveMax}; review through {replay.policy.thresholds.reviewMax}</p>
          <ul>{replay.policy.rules.map((rule) => <li key={rule.id}>{rule.label} · {rule.points} points{rule.hardStop ? ' · hard stop' : ''}</li>)}</ul></>
        : <p className="decision-readonly-note">The stored policy definition could not be verified; no current policy was substituted.</p>}
      <details><summary>Original policy snapshot</summary><pre>{JSON.stringify(assessment.policy_snapshot, null, 2)}</pre></details>
    </section>

    <section className="panel replay-evidence-panel">
      <div className="panel-heading"><div><h2>Original evidence snapshot</h2>
        <p>These records are from the selected assessment and are not refreshed from current evidence.</p></div></div>
      {replay.sourceReferences.length
        ? <ul className="risk-evidence-list">{replay.sourceReferences.map((source, index) => <li key={`${source.documentId}:${source.claimId}:${index}`}>
          <FileText size={14} /><span><b>{source.documentName ?? 'Source document name not captured'}</b>
            <small>{source.pageNumber === null ? 'Page not recorded' : `Page ${source.pageNumber}`}</small>
            {source.value && <span>{source.value}</span>}
            {source.quote && <q>{source.quote}</q>}</span>
        </li>)}</ul>
        : <p className="decision-readonly-note">No source references were captured in this snapshot.</p>}
      <details><summary>View complete evidence snapshot</summary><pre>{JSON.stringify(replay.evidenceSnapshot, null, 2)}</pre></details>
    </section>

    <section className="panel replay-human-decisions">
      <div className="panel-heading"><div><h2>Human review history</h2>
        <p>Reviewer decisions are separate from the original recommendation and shown oldest first.</p></div></div>
      {replay.decisions.length
        ? <ol>{replay.decisions.map((decision) => <li key={decision.id}>
          <b>{decision.status.replaceAll('_', ' ')}</b> · Reviewer {decision.reviewer_id}
          <time dateTime={decision.decided_at}>{decision.decided_at}</time>
          <p>{decision.notes}</p>
          {decision.override_reason && <p><b>Override reason:</b> {decision.override_reason}</p>}
        </li>)}</ol>
        : <p>No human-review records are available for this assessment.</p>}
    </section>

    <section className="panel replay-audit-events">
      <div className="panel-heading"><div><h2>Related audit events</h2>
        <p>Events are shown in their original organization-ledger sequence.</p></div></div>
      {replay.auditEntries.length
        ? <ol>{replay.auditEntries.map((entry) => <li key={entry.id}>
          <b>#{entry.sequence_number} · {entry.event_type}</b> · {entry.entity_type}
          <time dateTime={entry.occurred_at}>{entry.occurred_at}</time>
          <details><summary>Stored event payload</summary><pre>{JSON.stringify(entry.payload, null, 2)}</pre></details>
        </li>)}</ol>
        : <p>No related ledger events are available for this assessment or its policy version.</p>}
    </section>
  </div>
}

function jsonRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}

function jsonString(value: unknown): string | null {
  return typeof value === 'string' ? value : null
}

function jsonNumber(value: unknown): number | null {
  return typeof value === 'number' ? value : null
}
