import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const migration = readFileSync(
  'supabase/migrations/202612040004_reject_future_policy_activation.sql',
  'utf8',
)

describe('future-effective policy activation migration', () => {
  it('preserves authorization and locking, rejecting a future policy before changing active versions', () => {
    expect(migration).toMatch(/security definer\s+set search_path = ''/i)
    expect(migration).toMatch(/role in \('owner', 'admin'\)/i)
    expect(migration).toMatch(/pg_advisory_xact_lock/i)
    expect(migration).toMatch(/for update/i)

    const rejectionIndex = migration.indexOf('v_effective_at > statement_timestamp()')
    const firstUpdateIndex = migration.indexOf('update public.decision_policies')
    const auditAppendIndex = migration.indexOf('append_decision_audit_event')
    expect(rejectionIndex).toBeGreaterThan(-1)
    expect(firstUpdateIndex).toBeGreaterThan(rejectionIndex)
    expect(auditAppendIndex).toBeGreaterThan(rejectionIndex)
    expect(migration).toMatch(/if p_enabled and v_effective_at > statement_timestamp\(\) then\s+raise exception/i)
    expect(migration).toContain("'A future-effective policy cannot be activated.'")
  })

  it('keeps policy activation audit recording after the successful state update', () => {
    const stateUpdateIndex = migration.lastIndexOf('update public.decision_policies')
    const auditAppendIndex = migration.indexOf('append_decision_audit_event')
    expect(stateUpdateIndex).toBeGreaterThan(-1)
    expect(auditAppendIndex).toBeGreaterThan(stateUpdateIndex)
  })
})
