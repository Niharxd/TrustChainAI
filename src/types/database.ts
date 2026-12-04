export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

type Table<Row, Insert = Partial<Row>, Update = Partial<Insert>> = {
  Row: Row
  Insert: Insert
  Update: Update
  Relationships: []
}

type Timestamped = {
  id: string
  created_at: string
  updated_at: string
}

export interface Database {
  public: {
    Tables: {
      profiles: Table<{ id: string; full_name: string | null; created_at: string; updated_at: string }>
      organizations: Table<Timestamped & { name: string; slug: string }>
      organization_members: Table<{
        organization_id: string
        user_id: string
        role: 'owner' | 'admin' | 'analyst' | 'viewer'
        created_at: string
      }>
      suppliers: Table<
        Timestamped & {
          organization_id: string
          name: string
          registration_number: string | null
          tax_identification_number: string | null
          country_code: string | null
          contact_name: string | null
          contact_email: string | null
          contact_phone: string | null
          status: 'active' | 'inactive' | 'onboarding' | 'pending_review'
        }
      >
      procurement_cases: Table<
        Timestamped & {
          organization_id: string
          supplier_id: string
          title: string
          description: string | null
          category: string | null
          estimated_contract_value: number | null
          currency: string
          status: 'draft' | 'in_review' | 'completed' | 'on_hold'
        }
      >
      evidence_documents: Table<
        Timestamped & {
          organization_id: string
          supplier_id: string | null
          procurement_case_id: string | null
          storage_path: string
          file_name: string
          mime_type: string
          file_size_bytes: number
          document_type: string
          extraction_status: 'pending' | 'processing' | 'completed' | 'failed'
          extracted_content: Json | null
          extraction_error: string | null
          expires_at: string | null
        }
      >
      evidence_claims: Table<
        Timestamped & {
          organization_id: string
          evidence_document_id: string
          claim_key: string
          claim_value: Json
          page_number: number | null
          confidence: number | null
        }
      >
      evidence_conflicts: Table<
        Timestamped & {
          organization_id: string
          supplier_id: string
          description: string
          severity: 'low' | 'medium' | 'high'
          status: 'open' | 'resolved' | 'dismissed'
        }
      >
      decision_policies: Table<
        Timestamped & {
          organization_id: string
          name: string
          description: string
          category: string
          version: number
          rules: Json
          is_active: boolean
          effective_at: string
        }
      >
      decisions: Table<
        Timestamped & {
          organization_id: string
          supplier_id: string
          procurement_case_id: string | null
          policy_version: number
          recommendation: 'approve' | 'review' | 'hold'
          risk_score: number
          inputs: Json
        }
      >
      decision_traces: Table<{
        id: string
        organization_id: string
        decision_id: string
        sequence_number: number
        event_type: string
        payload: Json
        created_at: string
      }>
      audit_events: Table<{
        id: string
        organization_id: string
        actor_id: string | null
        event_type: string
        resource_type: string
        resource_id: string | null
        payload: Json
        previous_hash: string | null
        event_hash: string | null
        created_at: string
      }>
      risk_assessments: Table<{
        id: string
        organization_id: string
        supplier_id: string
        procurement_case_id: string
        policy_id: string
        policy_version: number
        risk_score: number
        risk_category: 'LOW' | 'MEDIUM' | 'HIGH'
        recommendation: 'APPROVE' | 'REVIEW' | 'HOLD'
        risk_factors: Json
        policy_snapshot: Json
        evidence_snapshot: Json
        assessment_snapshot: Json
        assessed_at: string
        created_at: string
      }>
      human_decisions: Table<{
        id: string
        organization_id: string
        risk_assessment_id: string
        reviewer_id: string
        status: 'PENDING_REVIEW' | 'APPROVED' | 'REJECTED' | 'ON_HOLD' | 'NEEDS_MORE_EVIDENCE'
        notes: string
        override_reason: string | null
        decided_at: string
        created_at: string
      }>
      decision_audit_ledger: Table<{
        id: string
        organization_id: string
        sequence_number: number
        event_type: string
        actor_id: string | null
        entity_type: string
        entity_id: string
        occurred_at: string
        payload: Json
        previous_hash: string
        entry_hash: string
      }>
      outcome_feedback: Table<Timestamped & {
        organization_id: string
        decision_id: string
        outcome: string
        notes: string | null
      }>
    }
    Views: Record<string, never>
    Functions: {
      is_organization_member: { Args: { organization_uuid: string }; Returns: boolean }
      has_organization_role: {
        Args: { organization_uuid: string; allowed_roles: string[] }
        Returns: boolean
      }
      create_organization_with_owner: {
        Args: { p_name: string; p_slug: string }
        Returns: string
      }
      create_decision_policy_version: {
        Args: {
          p_organization_id: string
          p_actor_id: string
          p_name: string
          p_description: string
          p_category: string
          p_effective_at: string
          p_rules: Json
        }
        Returns: string
      }
      set_decision_policy_enabled: {
        Args: {
          p_organization_id: string
          p_actor_id: string
          p_policy_id: string
          p_enabled: boolean
        }
        Returns: boolean
      }
      record_risk_assessment: {
        Args: {
          p_organization_id: string
          p_actor_id: string
          p_supplier_id: string
          p_procurement_case_id: string
          p_policy_id: string
          p_policy_version: number
          p_risk_score: number
          p_risk_category: string
          p_recommendation: string
          p_risk_factors: Json
          p_policy_snapshot: Json
          p_evidence_snapshot: Json
          p_assessment_snapshot: Json
          p_assessed_at: string
        }
        Returns: string
      }
      record_human_decision: {
        Args: {
          p_organization_id: string
          p_actor_id: string
          p_risk_assessment_id: string
          p_status: string
          p_notes: string
          p_override_reason: string | null
        }
        Returns: string
      }
      replace_evidence_claims_after_reprocess: {
        Args: { p_document_id: string; p_claims: Json }
        Returns: number
      }
      verify_decision_audit_chain: {
        Args: { p_organization_id: string }
        Returns: Json
      }
    }
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}
