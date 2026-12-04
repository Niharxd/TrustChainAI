import { AlertTriangle, FlaskConical, ShieldCheck } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { decisionPolicySchema } from '../lib/decision-policy'
import {
  riskSimulationOptionsSchema,
  simulateRiskAssessment,
  type RiskSimulationOptions,
  type RiskSimulationResult,
} from '../lib/risk-simulator'
import { listRiskAssessments, type RiskAssessmentRow } from '../services/decision-workflow'

export function RiskSimulatorWorkspace({ organizationId }: { organizationId?: string }) {
  const [assessments, setAssessments] = useState<RiskAssessmentRow[] | null>(null)
  const [selectedId, setSelectedId] = useState('')
  const [options, setOptions] = useState<RiskSimulationOptions>({
    renewExpiredCertificate: false,
    addRegistrationEvidence: false,
    resolveAddressConflict: false,
    addMissingMandatoryEvidence: false,
    approveMax: 29,
    reviewMax: 59,
  })
  const [result, setResult] = useState<RiskSimulationResult | null>(null)
  const [error, setError] = useState('')
  const assessmentRows = assessments ?? []
  const loading = assessments === null && !error

  const refresh = useCallback(async () => {
    if (!organizationId) return
    const rows = await listRiskAssessments(organizationId)
    setAssessments(rows)
    setSelectedId((current) => rows.some((item) => item.id === current) ? current : rows[0]?.id ?? '')
  }, [organizationId])

  useEffect(() => {
    let active = true
    if (!organizationId) return
    void Promise.resolve().then(refresh)
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : 'Unable to load saved assessments.')
      })
    return () => { active = false }
  }, [organizationId, refresh])

  const selected = assessmentRows.find((assessment) => assessment.id === selectedId)
  const parsedPolicy = useMemo(() => {
    if (!selected) return null
    const parsed = decisionPolicySchema.safeParse(selected.policy_snapshot)
    return parsed.success ? parsed.data : null
  }, [selected])

  function updateOption<K extends keyof RiskSimulationOptions>(key: K, value: RiskSimulationOptions[K]) {
    setOptions((current) => ({ ...current, [key]: value }))
    setResult(null)
  }

  function runSimulation() {
    if (!selected) return
    setError('')
    const parsedOptions = riskSimulationOptionsSchema.safeParse(options)
    if (!parsedOptions.success) {
      setError(parsedOptions.error.issues[0]?.message ?? 'The hypothetical policy thresholds are invalid.')
      return
    }
    try {
      setResult(simulateRiskAssessment({
        evidenceSnapshot: selected.evidence_snapshot,
        policySnapshot: selected.policy_snapshot,
        originalAssessment: selected.assessment_snapshot,
      }, parsedOptions.data))
    } catch (reason) {
      setResult(null)
      setError(reason instanceof Error ? reason.message : 'Unable to simulate this saved assessment.')
    }
  }

  if (!organizationId) return <div className="workflow-state error-state" role="alert">Your organization could not be verified.</div>
  if (loading) return <div className="workflow-state" role="status"><span className="spinner" />Loading saved assessment snapshots…</div>

  return <div className="content-stack simulator-workspace">
    <div className="hypothetical-banner"><FlaskConical size={18} /><div><b>Hypothetical scenario only</b><p>Changes are applied to an in-memory copy. No evidence, policy, assessment, human decision, or audit entry is modified.</p></div></div>
    {error && <div className="form-message error" role="alert"><AlertTriangle size={15} />{error}</div>}
    {!assessmentRows.length
      ? <section className="panel workflow-empty"><ShieldCheck size={21} /><h3>No saved assessment to simulate</h3><p>Run a server-calculated assessment first. The simulator never creates an official decision.</p></section>
      : <div className="simulator-grid">
        <section className="panel simulator-controls">
          <h2>Scenario inputs</h2>
          <p>Choose an immutable assessment snapshot, then select changes to test.</p>
          <label className="scenario-assessment-select">Assessment
            <select value={selectedId} onChange={(event) => {
              const next = assessmentRows.find((item) => item.id === event.target.value)
              setSelectedId(event.target.value)
              setResult(null)
              if (!next) return
              const nextPolicy = decisionPolicySchema.safeParse(next.policy_snapshot)
              if (nextPolicy.success) {
                setOptions((current) => ({
                  ...current,
                  approveMax: nextPolicy.data.thresholds.approveMax,
                  reviewMax: nextPolicy.data.thresholds.reviewMax,
                }))
              }
            }}>
              {assessmentRows.map((assessment) => <option value={assessment.id} key={assessment.id}>
                {new Date(assessment.assessed_at).toLocaleString()} · {assessment.recommendation} · v{assessment.policy_version}
              </option>)}
            </select>
          </label>
          <div className="scenario-option-list">
            <label><input type="checkbox" checked={options.renewExpiredCertificate}
              onChange={(event) => updateOption('renewExpiredCertificate', event.target.checked)} />
              <span><b>Certificate renewal</b><small>Hypothetically renew expired quality certification.</small></span></label>
            <label><input type="checkbox" checked={options.addRegistrationEvidence}
              onChange={(event) => updateOption('addRegistrationEvidence', event.target.checked)} />
              <span><b>New registration evidence</b><small>Assume missing supplier registration proof is provided.</small></span></label>
            <label><input type="checkbox" checked={options.resolveAddressConflict}
              onChange={(event) => updateOption('resolveAddressConflict', event.target.checked)} />
              <span><b>Resolve address conflict</b><small>Assume a reviewer resolves conflicting registered addresses.</small></span></label>
            <label><input type="checkbox" checked={options.addMissingMandatoryEvidence}
              onChange={(event) => updateOption('addMissingMandatoryEvidence', event.target.checked)} />
              <span><b>Provide mandatory evidence</b><small>Assume missing or unverified mandatory items are verified.</small></span></label>
          </div>
          <div className="simulator-thresholds">
            <label>Hypothetical approve threshold<input type="number" min={0} max={99} value={options.approveMax}
              onChange={(event) => updateOption('approveMax', Number(event.target.value))} /></label>
            <label>Hypothetical review threshold<input type="number" min={1} max={100} value={options.reviewMax}
              onChange={(event) => updateOption('reviewMax', Number(event.target.value))} /></label>
          </div>
          <button className="button button-primary" type="button" disabled={!parsedPolicy} onClick={runSimulation}>Run hypothetical simulation</button>
          {!parsedPolicy && <small className="simulator-error">The stored policy snapshot is invalid.</small>}
        </section>

        <section className="panel simulator-result">
          {!result
            ? <div className="result-placeholder"><span><FlaskConical size={22} /></span><h2>Compare before and after</h2><p>Results are calculated deterministically from the selected snapshot and clearly separated from official decisions.</p></div>
            : <div className="simulated-results">
              <div className="simulated-results-heading"><span className="eyebrow">Hypothetical result · not saved</span><h2>Risk comparison</h2></div>
              <div className="simulated-score-grid">
                <ScoreSummary label="Original score" score={result.original.riskScore} recommendation={result.original.recommendation} />
                <ScoreSummary label="Simulated score" score={result.simulated.riskScore} recommendation={result.simulated.recommendation} />
              </div>
              <div className="scenario-factor-changes"><b>Changed risk factors</b>
                {result.changedFactorIds.length
                  ? <ul>{result.changedFactorIds.map((id) => <li key={id}>{result.original.factors.find((factor) => factor.id === id)?.label ??
                    result.simulated.factors.find((factor) => factor.id === id)?.label ?? id}</li>)}</ul>
                  : <p>No risk factor changed under the selected assumptions.</p>}
              </div>
              <div className="scenario-hard-stops"><b>Hard stops remaining</b>
                {result.simulated.hardStops.length
                  ? <ul>{result.simulated.hardStops.map((hardStop) => <li key={hardStop}>{hardStop}</li>)}</ul>
                  : <p>No policy hard stops remain in this hypothetical scenario.</p>}
              </div>
            </div>}
        </section>
      </div>}
  </div>
}

function ScoreSummary({ label, score, recommendation }: { label: string; score: number; recommendation: string }) {
  return <div className="simulated-score-card">
    <small>{label}</small><b>{score}</b><span>{recommendation}</span>
  </div>
}
