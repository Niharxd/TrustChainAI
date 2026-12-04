import { AlertTriangle, Check, Fingerprint, RefreshCw, ShieldCheck } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import {
  listDecisionAuditEntries,
  verifyDecisionAuditChain,
  type DecisionAuditEntry,
} from '../services/decision-workflow'

type Verification = Awaited<ReturnType<typeof verifyDecisionAuditChain>>

export function AuditLedgerWorkspace({ organizationId }: { organizationId?: string }) {
  const [entries, setEntries] = useState<DecisionAuditEntry[] | null>(null)
  const [verification, setVerification] = useState<Verification | null>(null)
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState('')
  const entryRows = entries ?? []
  const loading = entries === null && !error

  const refresh = useCallback(async () => {
    if (!organizationId) return
    const [currentEntries, verificationResult] = await Promise.all([
      listDecisionAuditEntries(organizationId),
      verifyDecisionAuditChain(organizationId),
    ])
    setEntries(currentEntries)
    setVerification(verificationResult)
    setError('')
  }, [organizationId])

  useEffect(() => {
    let active = true
    if (!organizationId) return
    void Promise.resolve().then(refresh)
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : 'Unable to load the audit ledger.')
      })
    return () => { active = false }
  }, [organizationId, refresh])

  if (!organizationId) return <div className="workflow-state error-state" role="alert">Your organization could not be verified.</div>
  if (loading) return <div className="workflow-state" role="status"><span className="spinner" />Verifying organization audit history…</div>

  return <div className="content-stack audit-ledger-workspace">
    {error && <div className="form-message error" role="alert"><AlertTriangle size={15} />{error}</div>}
    <section className={`ledger-verification-panel ${verification?.valid ? 'verified' : 'invalid'}`} aria-live="polite">
      {verification?.valid ? <ShieldCheck size={20} /> : <AlertTriangle size={20} />}
      <div><b>{verification?.valid ? 'Ledger chain verified' : 'Ledger integrity check failed'}</b>
        <p>{verification?.valid
          ? `${verification.entryCount} entries verified from the organization genesis hash through the stored ledger head.`
          : `The first detected inconsistency is near sequence ${verification?.firstInvalidSequence ?? 'unknown'}.`}</p>
      </div>
      <button type="button" className="button button-secondary" disabled={checking} onClick={() => {
        setChecking(true)
        setError('')
        void refresh().catch((reason: unknown) => {
          setError(reason instanceof Error ? reason.message : 'Unable to verify the audit ledger.')
        }).finally(() => setChecking(false))
      }}><RefreshCw size={14} />{checking ? 'Checking…' : 'Verify again'}</button>
    </section>
    <div className="ledger-caveat"><Fingerprint size={16} /><span>SHA-256 links make ordinary record changes detectable. They do not prevent a privileged database administrator from rewriting the ledger and its stored head.</span></div>
    <section className="panel table-panel">
      <div className="panel-heading"><div><h2>Decision and policy events</h2><p>Newest entries first · at most 200 shown · full chain checked by the database.</p></div></div>
      {entryRows.length === 0
        ? <div className="workflow-empty"><Check size={20} /><h3>No decision events recorded</h3><p>Policy changes, official assessments and reviewer decisions append events here.</p></div>
        : <div className="audit-entry-list">{entryRows.map((entry) => <details className="audit-entry" key={entry.id}>
          <summary><span className="audit-sequence">#{entry.sequence_number}</span>
            <span className="audit-event-copy"><b>{entry.event_type}</b><small>{entry.entity_type} · {entry.entity_id}</small></span>
            <span className="audit-actor">{entry.actor_id ?? 'System'}</span>
            <time>{new Date(entry.occurred_at).toLocaleString()}</time></summary>
          <div className="audit-entry-details">
            <div><small>Previous hash</small><code>{entry.previous_hash}</code></div>
            <div><small>Entry hash</small><code>{entry.entry_hash}</code></div>
            <div><small>Event payload</small><pre>{JSON.stringify(entry.payload, null, 2)}</pre></div>
          </div>
        </details>)}</div>}
    </section>
  </div>
}
