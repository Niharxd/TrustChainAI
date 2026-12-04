import { AlertTriangle, Check, Plus, ShieldCheck } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import {
  createDefaultItHardwarePolicy,
  newDecisionPolicySchema,
} from '../lib/decision-policy'
import { getEvidenceRequirements } from '../lib/evidence-requirements'
import {
  createPolicyVersion,
  listDecisionPolicies,
  setPolicyEnabled,
  type DecisionPolicyRow,
} from '../services/decision-workflow'

export function PolicyWorkspace({ organizationId, role }: { organizationId?: string; role?: string }) {
  const [policies, setPolicies] = useState<DecisionPolicyRow[] | null>(null)
  const [draft, setDraft] = useState(() => createDefaultItHardwarePolicy())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const policyRows = policies ?? []
  const loading = policies === null && !error
  const isAdministrator = role === 'owner' || role === 'admin'

  const refresh = useCallback(async () => {
    if (!organizationId) return
    setPolicies(await listDecisionPolicies(organizationId))
    setError('')
  }, [organizationId])

  useEffect(() => {
    let active = true
    if (!organizationId) return
    void Promise.resolve().then(refresh)
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : 'Unable to load policy versions.')
      })
    return () => { active = false }
  }, [organizationId, refresh])

  function updateRulePoints(ruleId: string, value: string) {
    const points = Number(value)
    if (!Number.isInteger(points) || points < 0 || points > 100) return
    setDraft((current) => ({
      ...current,
      rules: current.rules.map((rule) => rule.id === ruleId ? { ...rule, points } : rule),
    }))
  }

  function updateRuleHardStop(ruleId: string, hardStop: boolean) {
    setDraft((current) => ({
      ...current,
      rules: current.rules.map((rule) => rule.id === ruleId ? { ...rule, hardStop } : rule),
    }))
  }

  function setEffectiveDate(value: string) {
    setDraft((current) => ({
      ...current,
      effectiveDate: value ? new Date(value).toISOString() : '',
    }))
  }

  function setMandatoryEvidence(requirementId: string, mandatory: boolean) {
    setDraft((current) => ({
      ...current,
      mandatoryEvidence: mandatory
        ? [...current.mandatoryEvidence, requirementId]
        : current.mandatoryEvidence.filter((id) => id !== requirementId),
    }))
  }

  async function saveVersion() {
    if (!organizationId) return
    setError('')
    setNotice('')
    const parsed = newDecisionPolicySchema.safeParse(draft)
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'The policy definition is invalid.')
      return
    }
    setBusy(true)
    try {
      const { policyId } = await createPolicyVersion(organizationId, parsed.data)
      await refresh()
      setNotice(`A new immutable policy version was created (${policyId.slice(0, 8)}…).`)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to create the policy version.')
    } finally {
      setBusy(false)
    }
  }

  async function togglePolicy(policy: DecisionPolicyRow) {
    if (!organizationId) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await setPolicyEnabled(organizationId, policy.id, !policy.is_active)
      await refresh()
      setNotice(`Policy v${policy.version} is now ${policy.is_active ? 'disabled' : 'enabled'}.`)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to update policy activation.')
    } finally {
      setBusy(false)
    }
  }

  if (!organizationId) return <div className="workflow-state error-state" role="alert">Your organization could not be verified.</div>
  if (loading) return <div className="workflow-state" role="status"><span className="spinner" />Loading organization policies…</div>

  return <div className="content-stack policy-workspace">
    {notice && <div className="form-message success" role="status"><Check size={15} />{notice}</div>}
    {error && <div className="form-message error" role="alert"><AlertTriangle size={15} />{error}</div>}
    <div className="policy-summary">
      <span className="feature-icon"><ShieldCheck size={20} /></span>
      <div><b>Deterministic policy versions</b><p>Risk weights are illustrative configuration, not industry standards. New versions never rewrite historical assessments.</p></div>
      <span className="coming-chip"><span />{policyRows.length} version{policyRows.length === 1 ? '' : 's'}</span>
    </div>
    <section className="panel table-panel">
      <div className="panel-heading"><div><h2>Policy library</h2><p>Organization-scoped rules, thresholds and activation history.</p></div></div>
      {policyRows.length === 0
        ? <div className="workflow-empty"><ShieldCheck size={21} /><h3>No policy versions saved</h3><p>Create the initial IT Hardware policy or configure its thresholds and rule weights below.</p></div>
        : <div className="policy-version-list">{policyRows.map((policy) => <article className="policy-version-row" key={policy.id}>
          <div><span className={`workflow-status ${policy.is_active ? 'positive' : 'muted'}`}>{policy.is_active ? 'Enabled' : 'Disabled'}</span>
            <h3>{policy.name} <small>v{policy.version}</small></h3>
            <p>{policy.description || 'No description'} · {policy.category} · Effective {new Date(policy.effective_at).toLocaleDateString()}</p></div>
          {isAdministrator && <button className="button button-secondary" type="button" disabled={busy} onClick={() => void togglePolicy(policy)}>
            {policy.is_active ? 'Disable' : 'Enable'} version
          </button>}
        </article>)}</div>}
    </section>

    {isAdministrator
      ? <section className="panel policy-editor">
        <div className="panel-heading"><div><h2>Create a new IT Hardware version</h2><p>Existing versions remain unchanged and continue to appear in saved assessments.</p></div></div>
        <div className="policy-threshold-fields">
          <label>Policy name<input value={draft.name} onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))} maxLength={160} /></label>
          <label>Description<input value={draft.description} onChange={(event) => setDraft((current) => ({ ...current, description: event.target.value }))} maxLength={1000} /></label>
          <label>Procurement category key<input value={draft.category} onChange={(event) => setDraft((current) => ({ ...current, category: event.target.value }))} /></label>
          <label>Effective date<input type="datetime-local" value={dateTimeLocalValue(draft.effectiveDate)}
            onChange={(event) => setEffectiveDate(event.target.value)} /></label>
          <label>Approve through<input type="number" min={0} max={99} value={draft.thresholds.approveMax}
            onChange={(event) => setDraft((current) => ({ ...current, thresholds: { ...current.thresholds, approveMax: Number(event.target.value) } }))} /></label>
          <label>Review through<input type="number" min={1} max={100} value={draft.thresholds.reviewMax}
            onChange={(event) => setDraft((current) => ({ ...current, thresholds: { ...current.thresholds, reviewMax: Number(event.target.value) } }))} /></label>
        </div>
        <div className="policy-rule-editor"><h3>Risk contributions</h3>
          {draft.rules.map((rule) => <div key={rule.id}><span><b>{rule.label}</b><small>{rule.description}</small></span>
            <input aria-label={`${rule.label} risk points`} type="number" min={0} max={100} value={rule.points}
              onChange={(event) => updateRulePoints(rule.id, event.target.value)} />
            <span className="policy-rule-options">points<label><input type="checkbox" checked={rule.hardStop}
              onChange={(event) => updateRuleHardStop(rule.id, event.target.checked)} />Hard stop</label></span>
          </div>)}
        </div>
        <div className="policy-requirements-editor"><h3>Mandatory evidence requirements</h3>
          {getEvidenceRequirements(draft.category).map((requirement) => <label key={requirement.id}>
            <input type="checkbox" checked={draft.mandatoryEvidence.includes(requirement.id)}
              onChange={(event) => setMandatoryEvidence(requirement.id, event.target.checked)} />
            <span>{requirement.label}</span>
          </label>)}
        </div>
        <div className="policy-editor-footer">
          <span>Saving creates the next policy version and activates it for this category.</span>
          <button className="button button-primary" type="button" disabled={busy} onClick={() => void saveVersion()}>
            <Plus size={15} />{busy ? 'Saving…' : 'Save new version'}
          </button>
        </div>
      </section>
      : <div className="decision-readonly-note">Only organization owners and admins can create or enable policy versions.</div>}
  </div>
}

function dateTimeLocalValue(value: string): string {
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return ''
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}
