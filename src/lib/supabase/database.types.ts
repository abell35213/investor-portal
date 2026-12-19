
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "acknowledgments": {
                  Row: {
                    "accepted_at": string,"disclosure_key": string,"document_id": string | null,"id": string,"ip": unknown,"org_id": string,"signature_name": string | null,"user_agent": string | null,"user_id": string,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_at"?: string,"disclosure_key": string,"document_id"?: string | null,"id"?: string,"ip"?: unknown,"org_id": string,"signature_name"?: string | null,"user_agent"?: string | null,"user_id": string,"version": number
                  }
                  Update: {
                    "accepted_at"?: string,"disclosure_key"?: string,"document_id"?: string | null,"id"?: string,"ip"?: unknown,"org_id"?: string,"signature_name"?: string | null,"user_agent"?: string | null,"user_id"?: string,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "acknowledgments_document_id_org_id_fkey"
      columns: ["document_id","org_id"]
isOneToOne: false
      referencedRelation: "documents"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "acknowledgments_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "acknowledgments_user_id_org_id_fkey"
      columns: ["user_id","org_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id","org_id"]
    }
                  ]
                },"ai_usage": {
                  Row: {
                    "cache_write_tokens": number,"cached_tokens": number,"cost_usd": number | null,"created_at": string,"document_id": string | null,"feature": string,"id": string,"input_tokens": number,"model_id": string,"org_id": string,"output_tokens": number,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "cache_write_tokens"?: number,"cached_tokens"?: number,"cost_usd"?: number | null,"created_at"?: string,"document_id"?: string | null,"feature": string,"id"?: string,"input_tokens": number,"model_id": string,"org_id": string,"output_tokens": number,"user_id"?: string | null
                  }
                  Update: {
                    "cache_write_tokens"?: number,"cached_tokens"?: number,"cost_usd"?: number | null,"created_at"?: string,"document_id"?: string | null,"feature"?: string,"id"?: string,"input_tokens"?: number,"model_id"?: string,"org_id"?: string,"output_tokens"?: number,"user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "ai_usage_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ai_usage_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"audit_log": {
                  Row: {
                    "aal": string | null,"action": string,"actor_id": string | null,"after": Json | null,"before": Json | null,"created_at": string,"entity": string | null,"entity_id": string | null,"id": number,"ip": unknown,"org_id": string,"user_agent": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "aal"?: string | null,"action": string,"actor_id"?: string | null,"after"?: Json | null,"before"?: Json | null,"created_at"?: string,"entity"?: string | null,"entity_id"?: string | null,"id"?: never,"ip"?: unknown,"org_id": string,"user_agent"?: string | null
                  }
                  Update: {
                    "aal"?: string | null,"action"?: string,"actor_id"?: string | null,"after"?: Json | null,"before"?: Json | null,"created_at"?: string,"entity"?: string | null,"entity_id"?: string | null,"id"?: never,"ip"?: unknown,"org_id"?: string,"user_agent"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "audit_log_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"deal_assignments": {
                  Row: {
                    "access_expires_at": string | null,"created_at": string,"created_by": string | null,"deal_id": string,"ended_at": string | null,"ended_reason": string | null,"expiry_follows_renovation": boolean,"id": string,"org_id": string,"profile_id": string,"property_id": string,"role": Database["public"]['Enums']["assignment_role"]
                  }
                  ComputedFields: never
                  Insert: {
                    "access_expires_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"deal_id": string,"ended_at"?: string | null,"ended_reason"?: string | null,"expiry_follows_renovation"?: boolean,"id"?: string,"org_id": string,"profile_id": string,"property_id": string,"role": Database["public"]['Enums']["assignment_role"]
                  }
                  Update: {
                    "access_expires_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"deal_id"?: string,"ended_at"?: string | null,"ended_reason"?: string | null,"expiry_follows_renovation"?: boolean,"id"?: string,"org_id"?: string,"profile_id"?: string,"property_id"?: string,"role"?: Database["public"]['Enums']["assignment_role"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "deal_assignments_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "deal_assignments_deal_id_org_id_fkey"
      columns: ["deal_id","org_id"]
isOneToOne: false
      referencedRelation: "deals"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "deal_assignments_deal_id_property_id_fkey"
      columns: ["deal_id","property_id"]
isOneToOne: false
      referencedRelation: "deals"
      referencedColumns: ["id","property_id"]
    },{
      foreignKeyName: "deal_assignments_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "deal_assignments_profile_id_org_id_fkey"
      columns: ["profile_id","org_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id","org_id"]
    }
                  ]
                },"deal_financials": {
                  Row: {
                    "appraisal_effective_date": string | null,"appraisal_extraction_id": string | null,"appraised_value_cents": number | null,"approved_at": string | null,"approved_by": string | null,"cash_to_close_cents": number | null,"closing_costs_cents": number | null,"closing_date": string | null,"created_at": string,"deal_id": string,"earnest_money_credit_cents": number | null,"loan_amount_cents": number | null,"market_rent_cents": number | null,"org_id": string,"purchase_price_cents": number | null,"seller_credits_cents": number | null,"settlement_extraction_id": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "appraisal_effective_date"?: string | null,"appraisal_extraction_id"?: string | null,"appraised_value_cents"?: number | null,"approved_at"?: string | null,"approved_by"?: string | null,"cash_to_close_cents"?: number | null,"closing_costs_cents"?: number | null,"closing_date"?: string | null,"created_at"?: string,"deal_id": string,"earnest_money_credit_cents"?: number | null,"loan_amount_cents"?: number | null,"market_rent_cents"?: number | null,"org_id": string,"purchase_price_cents"?: number | null,"seller_credits_cents"?: number | null,"settlement_extraction_id"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "appraisal_effective_date"?: string | null,"appraisal_extraction_id"?: string | null,"appraised_value_cents"?: number | null,"approved_at"?: string | null,"approved_by"?: string | null,"cash_to_close_cents"?: number | null,"closing_costs_cents"?: number | null,"closing_date"?: string | null,"created_at"?: string,"deal_id"?: string,"earnest_money_credit_cents"?: number | null,"loan_amount_cents"?: number | null,"market_rent_cents"?: number | null,"org_id"?: string,"purchase_price_cents"?: number | null,"seller_credits_cents"?: number | null,"settlement_extraction_id"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "deal_financials_appraisal_extraction_id_fkey"
      columns: ["appraisal_extraction_id"]
isOneToOne: false
      referencedRelation: "document_extractions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "deal_financials_approved_by_fkey"
      columns: ["approved_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "deal_financials_deal_id_org_id_fkey"
      columns: ["deal_id","org_id"]
isOneToOne: false
      referencedRelation: "deals"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "deal_financials_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "deal_financials_settlement_extraction_id_fkey"
      columns: ["settlement_extraction_id"]
isOneToOne: false
      referencedRelation: "document_extractions"
      referencedColumns: ["id"]
    }
                  ]
                },"deal_internal": {
                  Row: {
                    "acquisition_price_cents": number | null,"created_at": string,"deal_id": string,"margin_cents": number | null,"notes": string | null,"org_id": string,"rehab_actual_cents": number | null,"rehab_budget_cents": number | null,"updated_at": string,"updated_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "acquisition_price_cents"?: number | null,"created_at"?: string,"deal_id": string,"margin_cents"?: number | null,"notes"?: string | null,"org_id": string,"rehab_actual_cents"?: number | null,"rehab_budget_cents"?: number | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "acquisition_price_cents"?: number | null,"created_at"?: string,"deal_id"?: string,"margin_cents"?: number | null,"notes"?: string | null,"org_id"?: string,"rehab_actual_cents"?: number | null,"rehab_budget_cents"?: number | null,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "deal_internal_deal_id_org_id_fkey"
      columns: ["deal_id","org_id"]
isOneToOne: false
      referencedRelation: "deals"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "deal_internal_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "deal_internal_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"deals": {
                  Row: {
                    "closed_on": string | null,"contract_price_cents": number | null,"created_at": string,"created_by": string | null,"entity_id": string,"id": string,"org_id": string,"property_id": string,"reserved_on": string | null,"stage": Database["public"]['Enums']["deal_stage"],"stage_entered_at": string,"target_close_date": string | null,"terminated_on": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "closed_on"?: string | null,"contract_price_cents"?: number | null,"created_at"?: string,"created_by"?: string | null,"entity_id": string,"id"?: string,"org_id": string,"property_id": string,"reserved_on"?: string | null,"stage"?: Database["public"]['Enums']["deal_stage"],"stage_entered_at"?: string,"target_close_date"?: string | null,"terminated_on"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "closed_on"?: string | null,"contract_price_cents"?: number | null,"created_at"?: string,"created_by"?: string | null,"entity_id"?: string,"id"?: string,"org_id"?: string,"property_id"?: string,"reserved_on"?: string | null,"stage"?: Database["public"]['Enums']["deal_stage"],"stage_entered_at"?: string,"target_close_date"?: string | null,"terminated_on"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "deals_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "deals_entity_id_org_id_fkey"
      columns: ["entity_id","org_id"]
isOneToOne: false
      referencedRelation: "investing_entities"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "deals_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "deals_property_id_org_id_fkey"
      columns: ["property_id","org_id"]
isOneToOne: false
      referencedRelation: "properties"
      referencedColumns: ["id","org_id"]
    }
                  ]
                },"document_extractions": {
                  Row: {
                    "classifier_model_id": string | null,"created_at": string,"doc_type_detected": Database["public"]['Enums']["extraction_doc_type"],"document_id": string,"fields": NonNullable<Json>,"fields_edited_at": string | null,"fields_edited_by": string | null,"flags": NonNullable<Json>,"id": string,"model_fields": NonNullable<Json>,"model_id": string,"org_id": string,"page_end": number,"page_start": number,"reject_reason": string | null,"rent_schedule_detected": boolean,"reviewed_at": string | null,"reviewed_by": string | null,"run_id": string | null,"schema_version": string,"status": Database["public"]['Enums']["extraction_review_status"],"updated_at": string,"validation_status": Database["public"]['Enums']["extraction_validation_status"]
                  }
                  ComputedFields: never
                  Insert: {
                    "classifier_model_id"?: string | null,"created_at"?: string,"doc_type_detected": Database["public"]['Enums']["extraction_doc_type"],"document_id": string,"fields": NonNullable<Json>,"fields_edited_at"?: string | null,"fields_edited_by"?: string | null,"flags"?: NonNullable<Json>,"id"?: string,"model_fields": NonNullable<Json>,"model_id": string,"org_id": string,"page_end": number,"page_start": number,"reject_reason"?: string | null,"rent_schedule_detected"?: boolean,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"run_id"?: string | null,"schema_version": string,"status"?: Database["public"]['Enums']["extraction_review_status"],"updated_at"?: string,"validation_status"?: Database["public"]['Enums']["extraction_validation_status"]
                  }
                  Update: {
                    "classifier_model_id"?: string | null,"created_at"?: string,"doc_type_detected"?: Database["public"]['Enums']["extraction_doc_type"],"document_id"?: string,"fields"?: NonNullable<Json>,"fields_edited_at"?: string | null,"fields_edited_by"?: string | null,"flags"?: NonNullable<Json>,"id"?: string,"model_fields"?: NonNullable<Json>,"model_id"?: string,"org_id"?: string,"page_end"?: number,"page_start"?: number,"reject_reason"?: string | null,"rent_schedule_detected"?: boolean,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"run_id"?: string | null,"schema_version"?: string,"status"?: Database["public"]['Enums']["extraction_review_status"],"updated_at"?: string,"validation_status"?: Database["public"]['Enums']["extraction_validation_status"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "document_extractions_document_id_org_id_fkey"
      columns: ["document_id","org_id"]
isOneToOne: false
      referencedRelation: "documents"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "document_extractions_fields_edited_by_fkey"
      columns: ["fields_edited_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "document_extractions_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "document_extractions_reviewed_by_fkey"
      columns: ["reviewed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"document_requests": {
                  Row: {
                    "created_at": string,"deal_id": string | null,"doc_type": Database["public"]['Enums']["document_type"],"due_at": string | null,"entity_id": string,"id": string,"instructions": string | null,"last_reminded_on": string | null,"org_id": string,"reject_reason": Database["public"]['Enums']["request_reject_reason"] | null,"requested_by": string | null,"reviewed_at": string | null,"reviewed_by": string | null,"reviewer_note": string | null,"status": Database["public"]['Enums']["request_status"],"submitted_at": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"deal_id"?: string | null,"doc_type": Database["public"]['Enums']["document_type"],"due_at"?: string | null,"entity_id": string,"id"?: string,"instructions"?: string | null,"last_reminded_on"?: string | null,"org_id": string,"reject_reason"?: Database["public"]['Enums']["request_reject_reason"] | null,"requested_by"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"reviewer_note"?: string | null,"status"?: Database["public"]['Enums']["request_status"],"submitted_at"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"deal_id"?: string | null,"doc_type"?: Database["public"]['Enums']["document_type"],"due_at"?: string | null,"entity_id"?: string,"id"?: string,"instructions"?: string | null,"last_reminded_on"?: string | null,"org_id"?: string,"reject_reason"?: Database["public"]['Enums']["request_reject_reason"] | null,"requested_by"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"reviewer_note"?: string | null,"status"?: Database["public"]['Enums']["request_status"],"submitted_at"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "document_requests_deal_id_entity_id_fkey"
      columns: ["deal_id","entity_id"]
isOneToOne: false
      referencedRelation: "deals"
      referencedColumns: ["id","entity_id"]
    },{
      foreignKeyName: "document_requests_entity_id_org_id_fkey"
      columns: ["entity_id","org_id"]
isOneToOne: false
      referencedRelation: "investing_entities"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "document_requests_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "document_requests_requested_by_fkey"
      columns: ["requested_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "document_requests_reviewed_by_fkey"
      columns: ["reviewed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"documents": {
                  Row: {
                    "audience": Database["public"]['Enums']["document_audience"],"created_at": string,"deal_id": string | null,"doc_type": Database["public"]['Enums']["document_type"],"entity_id": string,"extraction_attempts": number,"extraction_error_code": string | null,"extraction_started_at": string | null,"extraction_status": Database["public"]['Enums']["extraction_status"],"file_name": string,"id": string,"legal_hold": boolean,"mime_type": string,"org_id": string,"prohibited_content_flagged_at": string | null,"quarantine_path": string | null,"request_id": string | null,"retain_until": string | null,"scan_status": Database["public"]['Enums']["scan_status"],"scanned_at": string | null,"sha256": string | null,"size_bytes": number,"source": Database["public"]['Enums']["document_source"],"storage_bucket": string,"storage_path": string | null,"updated_at": string,"uploaded_by": string | null,"version": number,"version_group_id": string,"visible_to_investor": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "audience": Database["public"]['Enums']["document_audience"],"created_at"?: string,"deal_id"?: string | null,"doc_type": Database["public"]['Enums']["document_type"],"entity_id": string,"extraction_attempts"?: number,"extraction_error_code"?: string | null,"extraction_started_at"?: string | null,"extraction_status"?: Database["public"]['Enums']["extraction_status"],"file_name": string,"id"?: string,"legal_hold"?: boolean,"mime_type": string,"org_id": string,"prohibited_content_flagged_at"?: string | null,"quarantine_path"?: string | null,"request_id"?: string | null,"retain_until"?: string | null,"scan_status"?: Database["public"]['Enums']["scan_status"],"scanned_at"?: string | null,"sha256"?: string | null,"size_bytes": number,"source": Database["public"]['Enums']["document_source"],"storage_bucket"?: string,"storage_path"?: string | null,"updated_at"?: string,"uploaded_by"?: string | null,"version"?: number,"version_group_id": string,"visible_to_investor"?: boolean
                  }
                  Update: {
                    "audience"?: Database["public"]['Enums']["document_audience"],"created_at"?: string,"deal_id"?: string | null,"doc_type"?: Database["public"]['Enums']["document_type"],"entity_id"?: string,"extraction_attempts"?: number,"extraction_error_code"?: string | null,"extraction_started_at"?: string | null,"extraction_status"?: Database["public"]['Enums']["extraction_status"],"file_name"?: string,"id"?: string,"legal_hold"?: boolean,"mime_type"?: string,"org_id"?: string,"prohibited_content_flagged_at"?: string | null,"quarantine_path"?: string | null,"request_id"?: string | null,"retain_until"?: string | null,"scan_status"?: Database["public"]['Enums']["scan_status"],"scanned_at"?: string | null,"sha256"?: string | null,"size_bytes"?: number,"source"?: Database["public"]['Enums']["document_source"],"storage_bucket"?: string,"storage_path"?: string | null,"updated_at"?: string,"uploaded_by"?: string | null,"version"?: number,"version_group_id"?: string,"visible_to_investor"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "documents_deal_id_entity_id_fkey"
      columns: ["deal_id","entity_id"]
isOneToOne: false
      referencedRelation: "deals"
      referencedColumns: ["id","entity_id"]
    },{
      foreignKeyName: "documents_entity_id_org_id_fkey"
      columns: ["entity_id","org_id"]
isOneToOne: false
      referencedRelation: "investing_entities"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "documents_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "documents_request_id_entity_id_fkey"
      columns: ["request_id","entity_id"]
isOneToOne: false
      referencedRelation: "document_requests"
      referencedColumns: ["id","entity_id"]
    },{
      foreignKeyName: "documents_uploaded_by_fkey"
      columns: ["uploaded_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"entity_members": {
                  Row: {
                    "accepted_at": string | null,"created_at": string,"entity_id": string,"id": string,"invited_by": string | null,"org_id": string,"role": Database["public"]['Enums']["entity_role"],"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_at"?: string | null,"created_at"?: string,"entity_id": string,"id"?: string,"invited_by"?: string | null,"org_id": string,"role": Database["public"]['Enums']["entity_role"],"user_id": string
                  }
                  Update: {
                    "accepted_at"?: string | null,"created_at"?: string,"entity_id"?: string,"id"?: string,"invited_by"?: string | null,"org_id"?: string,"role"?: Database["public"]['Enums']["entity_role"],"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "entity_members_entity_id_org_id_fkey"
      columns: ["entity_id","org_id"]
isOneToOne: false
      referencedRelation: "investing_entities"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "entity_members_invited_by_fkey"
      columns: ["invited_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "entity_members_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "entity_members_user_id_org_id_fkey"
      columns: ["user_id","org_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id","org_id"]
    }
                  ]
                },"extraction_validations": {
                  Row: {
                    "actual": string | null,"check_name": string,"created_at": string,"expected": string | null,"extraction_id": string,"fields": (string)[],"id": string,"org_id": string,"passed": boolean | null
                  }
                  ComputedFields: never
                  Insert: {
                    "actual"?: string | null,"check_name": string,"created_at"?: string,"expected"?: string | null,"extraction_id": string,"fields"?: (string)[],"id"?: string,"org_id": string,"passed"?: boolean | null
                  }
                  Update: {
                    "actual"?: string | null,"check_name"?: string,"created_at"?: string,"expected"?: string | null,"extraction_id"?: string,"fields"?: (string)[],"id"?: string,"org_id"?: string,"passed"?: boolean | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "extraction_validations_extraction_id_org_id_fkey"
      columns: ["extraction_id","org_id"]
isOneToOne: false
      referencedRelation: "document_extractions"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "extraction_validations_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"file_scans": {
                  Row: {
                    "document_id": string | null,"id": string,"org_id": string,"photo_id": string | null,"result": Database["public"]['Enums']["file_scan_result"],"scanned_at": string,"scanner": string,"sha256": string | null,"signature": string | null,"size_bytes": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "document_id"?: string | null,"id"?: string,"org_id": string,"photo_id"?: string | null,"result": Database["public"]['Enums']["file_scan_result"],"scanned_at"?: string,"scanner": string,"sha256"?: string | null,"signature"?: string | null,"size_bytes"?: number | null
                  }
                  Update: {
                    "document_id"?: string | null,"id"?: string,"org_id"?: string,"photo_id"?: string | null,"result"?: Database["public"]['Enums']["file_scan_result"],"scanned_at"?: string,"scanner"?: string,"sha256"?: string | null,"signature"?: string | null,"size_bytes"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "file_scans_document_id_org_id_fkey"
      columns: ["document_id","org_id"]
isOneToOne: false
      referencedRelation: "documents"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "file_scans_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "file_scans_photo_fkey"
      columns: ["photo_id","org_id"]
isOneToOne: false
      referencedRelation: "photos"
      referencedColumns: ["id","org_id"]
    }
                  ]
                },"investing_entities": {
                  Row: {
                    "created_at": string,"created_by": string | null,"ein_last4": string | null,"id": string,"legal_name": string,"org_id": string,"state": string,"type": Database["public"]['Enums']["entity_type"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"ein_last4"?: string | null,"id"?: string,"legal_name": string,"org_id": string,"state": string,"type": Database["public"]['Enums']["entity_type"],"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"ein_last4"?: string | null,"id"?: string,"legal_name"?: string,"org_id"?: string,"state"?: string,"type"?: Database["public"]['Enums']["entity_type"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "investing_entities_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "investing_entities_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"invitations": {
                  Row: {
                    "accepted_user_id": string | null,"approved_by": string | null,"created_at": string,"email": string,"entity_id": string | null,"entity_role": Database["public"]['Enums']["entity_role"] | null,"expires_at": string | null,"id": string,"org_id": string,"org_role": Database["public"]['Enums']["org_role"],"requested_by": string,"sent_at": string | null,"status": Database["public"]['Enums']["invitation_status"],"token_hash": string | null,"updated_at": string,"used_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_user_id"?: string | null,"approved_by"?: string | null,"created_at"?: string,"email": string,"entity_id"?: string | null,"entity_role"?: Database["public"]['Enums']["entity_role"] | null,"expires_at"?: string | null,"id"?: string,"org_id": string,"org_role": Database["public"]['Enums']["org_role"],"requested_by"?: string,"sent_at"?: string | null,"status"?: Database["public"]['Enums']["invitation_status"],"token_hash"?: string | null,"updated_at"?: string,"used_at"?: string | null
                  }
                  Update: {
                    "accepted_user_id"?: string | null,"approved_by"?: string | null,"created_at"?: string,"email"?: string,"entity_id"?: string | null,"entity_role"?: Database["public"]['Enums']["entity_role"] | null,"expires_at"?: string | null,"id"?: string,"org_id"?: string,"org_role"?: Database["public"]['Enums']["org_role"],"requested_by"?: string,"sent_at"?: string | null,"status"?: Database["public"]['Enums']["invitation_status"],"token_hash"?: string | null,"updated_at"?: string,"used_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "invitations_accepted_user_id_fkey"
      columns: ["accepted_user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invitations_approved_by_fkey"
      columns: ["approved_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invitations_entity_id_org_id_fkey"
      columns: ["entity_id","org_id"]
isOneToOne: false
      referencedRelation: "investing_entities"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "invitations_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invitations_requested_by_fkey"
      columns: ["requested_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"mfa_recovery_codes": {
                  Row: {
                    "code_hash": string,"created_at": string,"id": string,"org_id": string,"used_at": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code_hash": string,"created_at"?: string,"id"?: string,"org_id": string,"used_at"?: string | null,"user_id": string
                  }
                  Update: {
                    "code_hash"?: string,"created_at"?: string,"id"?: string,"org_id"?: string,"used_at"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "mfa_recovery_codes_user_id_org_id_fkey"
      columns: ["user_id","org_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id","org_id"]
    }
                  ]
                },"milestone_events": {
                  Row: {
                    "actor_id": string | null,"actor_role": Database["public"]['Enums']["org_role"] | null,"deal_id": string,"entered_at": string,"exited_at": string | null,"id": string,"org_id": string,"stage": Database["public"]['Enums']["deal_stage"]
                  }
                  ComputedFields: never
                  Insert: {
                    "actor_id"?: string | null,"actor_role"?: Database["public"]['Enums']["org_role"] | null,"deal_id": string,"entered_at"?: string,"exited_at"?: string | null,"id"?: string,"org_id": string,"stage": Database["public"]['Enums']["deal_stage"]
                  }
                  Update: {
                    "actor_id"?: string | null,"actor_role"?: Database["public"]['Enums']["org_role"] | null,"deal_id"?: string,"entered_at"?: string,"exited_at"?: string | null,"id"?: string,"org_id"?: string,"stage"?: Database["public"]['Enums']["deal_stage"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "milestone_events_actor_id_fkey"
      columns: ["actor_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "milestone_events_deal_id_org_id_fkey"
      columns: ["deal_id","org_id"]
isOneToOne: false
      referencedRelation: "deals"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "milestone_events_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"milestone_template_steps": {
                  Row: {
                    "created_at": string,"id": string,"investor_description": string | null,"label": string,"org_id": string,"responsible": Database["public"]['Enums']["milestone_party"],"sort_order": number,"stage": Database["public"]['Enums']["deal_stage"] | null,"template_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"investor_description"?: string | null,"label": string,"org_id": string,"responsible": Database["public"]['Enums']["milestone_party"],"sort_order": number,"stage"?: Database["public"]['Enums']["deal_stage"] | null,"template_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"investor_description"?: string | null,"label"?: string,"org_id"?: string,"responsible"?: Database["public"]['Enums']["milestone_party"],"sort_order"?: number,"stage"?: Database["public"]['Enums']["deal_stage"] | null,"template_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "milestone_template_steps_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "milestone_template_steps_template_id_org_id_fkey"
      columns: ["template_id","org_id"]
isOneToOne: false
      referencedRelation: "milestone_templates"
      referencedColumns: ["id","org_id"]
    }
                  ]
                },"milestone_templates": {
                  Row: {
                    "created_at": string,"id": string,"is_default": boolean,"name": string,"org_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"is_default"?: boolean,"name": string,"org_id": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"is_default"?: boolean,"name"?: string,"org_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "milestone_templates_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"milestones": {
                  Row: {
                    "completed_on": string | null,"created_at": string,"deal_id": string,"due_on": string | null,"id": string,"investor_description": string | null,"label": string,"org_id": string,"responsible": Database["public"]['Enums']["milestone_party"],"sort_order": number,"stage": Database["public"]['Enums']["deal_stage"] | null,"status": Database["public"]['Enums']["milestone_status"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "completed_on"?: string | null,"created_at"?: string,"deal_id": string,"due_on"?: string | null,"id"?: string,"investor_description"?: string | null,"label": string,"org_id": string,"responsible": Database["public"]['Enums']["milestone_party"],"sort_order": number,"stage"?: Database["public"]['Enums']["deal_stage"] | null,"status"?: Database["public"]['Enums']["milestone_status"],"updated_at"?: string
                  }
                  Update: {
                    "completed_on"?: string | null,"created_at"?: string,"deal_id"?: string,"due_on"?: string | null,"id"?: string,"investor_description"?: string | null,"label"?: string,"org_id"?: string,"responsible"?: Database["public"]['Enums']["milestone_party"],"sort_order"?: number,"stage"?: Database["public"]['Enums']["deal_stage"] | null,"status"?: Database["public"]['Enums']["milestone_status"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "milestones_deal_id_org_id_fkey"
      columns: ["deal_id","org_id"]
isOneToOne: false
      referencedRelation: "deals"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "milestones_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"organizations": {
                  Row: {
                    "created_at": string,"extraction_tolerance_cents": number,"id": string,"name": string,"retention_years": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"extraction_tolerance_cents"?: number,"id"?: string,"name": string,"retention_years"?: number,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"extraction_tolerance_cents"?: number,"id"?: string,"name"?: string,"retention_years"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"photos": {
                  Row: {
                    "ai_confidence": number | null,"ai_room": string | null,"alt_text": string,"captured_at": string | null,"created_at": string,"height": number | null,"id": string,"is_cover": boolean,"org_id": string,"pair_id": string | null,"phase": Database["public"]['Enums']["photo_phase"],"property_id": string,"quarantine_path": string | null,"room": string | null,"scan_status": Database["public"]['Enums']["scan_status"],"scanned_at": string | null,"scope_item_id": string | null,"sha256": string | null,"size_bytes": number | null,"source": string,"storage_path": string | null,"thumb_path": string | null,"updated_at": string,"uploaded_by": string | null,"width": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "ai_confidence"?: number | null,"ai_room"?: string | null,"alt_text": string,"captured_at"?: string | null,"created_at"?: string,"height"?: number | null,"id"?: string,"is_cover"?: boolean,"org_id": string,"pair_id"?: string | null,"phase": Database["public"]['Enums']["photo_phase"],"property_id": string,"quarantine_path"?: string | null,"room"?: string | null,"scan_status"?: Database["public"]['Enums']["scan_status"],"scanned_at"?: string | null,"scope_item_id"?: string | null,"sha256"?: string | null,"size_bytes"?: number | null,"source": string,"storage_path"?: string | null,"thumb_path"?: string | null,"updated_at"?: string,"uploaded_by"?: string | null,"width"?: number | null
                  }
                  Update: {
                    "ai_confidence"?: number | null,"ai_room"?: string | null,"alt_text"?: string,"captured_at"?: string | null,"created_at"?: string,"height"?: number | null,"id"?: string,"is_cover"?: boolean,"org_id"?: string,"pair_id"?: string | null,"phase"?: Database["public"]['Enums']["photo_phase"],"property_id"?: string,"quarantine_path"?: string | null,"room"?: string | null,"scan_status"?: Database["public"]['Enums']["scan_status"],"scanned_at"?: string | null,"scope_item_id"?: string | null,"sha256"?: string | null,"size_bytes"?: number | null,"source"?: string,"storage_path"?: string | null,"thumb_path"?: string | null,"updated_at"?: string,"uploaded_by"?: string | null,"width"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "photos_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "photos_property_id_org_id_fkey"
      columns: ["property_id","org_id"]
isOneToOne: false
      referencedRelation: "properties"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "photos_scope_item_id_property_id_fkey"
      columns: ["scope_item_id","property_id"]
isOneToOne: false
      referencedRelation: "scope_item_checklist"
      referencedColumns: ["id","property_id"]
    },{
      foreignKeyName: "photos_scope_item_id_property_id_fkey"
      columns: ["scope_item_id","property_id"]
isOneToOne: false
      referencedRelation: "scope_items"
      referencedColumns: ["id","property_id"]
    },{
      foreignKeyName: "photos_uploaded_by_fkey"
      columns: ["uploaded_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "created_at": string,"deactivated_at": string | null,"email": string,"full_name": string,"id": string,"last_mfa_at": string | null,"org_id": string,"phone": string | null,"role": Database["public"]['Enums']["org_role"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"deactivated_at"?: string | null,"email": string,"full_name": string,"id": string,"last_mfa_at"?: string | null,"org_id": string,"phone"?: string | null,"role": Database["public"]['Enums']["org_role"],"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"deactivated_at"?: string | null,"email"?: string,"full_name"?: string,"id"?: string,"last_mfa_at"?: string | null,"org_id"?: string,"phone"?: string | null,"role"?: Database["public"]['Enums']["org_role"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "profiles_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"properties": {
                  Row: {
                    "address_line1": string,"address_line2": string | null,"baths": number | null,"beds": number | null,"city": string,"county": string | null,"created_at": string,"created_by": string | null,"id": string,"org_id": string,"postal_code": string,"sqft": number | null,"state": string,"updated_at": string,"year_built": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "address_line1": string,"address_line2"?: string | null,"baths"?: number | null,"beds"?: number | null,"city": string,"county"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"org_id": string,"postal_code": string,"sqft"?: number | null,"state": string,"updated_at"?: string,"year_built"?: number | null
                  }
                  Update: {
                    "address_line1"?: string,"address_line2"?: string | null,"baths"?: number | null,"beds"?: number | null,"city"?: string,"county"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"org_id"?: string,"postal_code"?: string,"sqft"?: number | null,"state"?: string,"updated_at"?: string,"year_built"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "properties_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "properties_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"property_systems": {
                  Row: {
                    "created_at": string,"id": string,"install_year": number | null,"make_model": string | null,"notes": string | null,"org_id": string,"property_id": string,"system": Database["public"]['Enums']["property_system"],"updated_at": string,"updated_by": string | null,"warranty_doc_id": string | null,"warranty_expires_at": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"install_year"?: number | null,"make_model"?: string | null,"notes"?: string | null,"org_id": string,"property_id": string,"system": Database["public"]['Enums']["property_system"],"updated_at"?: string,"updated_by"?: string | null,"warranty_doc_id"?: string | null,"warranty_expires_at"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"install_year"?: number | null,"make_model"?: string | null,"notes"?: string | null,"org_id"?: string,"property_id"?: string,"system"?: Database["public"]['Enums']["property_system"],"updated_at"?: string,"updated_by"?: string | null,"warranty_doc_id"?: string | null,"warranty_expires_at"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "property_systems_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "property_systems_property_id_org_id_fkey"
      columns: ["property_id","org_id"]
isOneToOne: false
      referencedRelation: "properties"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "property_systems_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "property_systems_warranty_doc_id_org_id_fkey"
      columns: ["warranty_doc_id","org_id"]
isOneToOne: false
      referencedRelation: "documents"
      referencedColumns: ["id","org_id"]
    }
                  ]
                },"recovery_events": {
                  Row: {
                    "created_at": string,"id": string,"method": Database["public"]['Enums']["recovery_method"],"note": string | null,"org_id": string,"user_id": string,"verified_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"method": Database["public"]['Enums']["recovery_method"],"note"?: string | null,"org_id": string,"user_id": string,"verified_by"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"method"?: Database["public"]['Enums']["recovery_method"],"note"?: string | null,"org_id"?: string,"user_id"?: string,"verified_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "recovery_events_user_id_org_id_fkey"
      columns: ["user_id","org_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "recovery_events_verified_by_fkey"
      columns: ["verified_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"scope_items": {
                  Row: {
                    "category": string,"completed_at": string | null,"completed_by": string | null,"created_at": string,"created_by": string | null,"deal_id": string,"description": string,"id": string,"org_id": string,"planned_cost_cents": number | null,"property_id": string,"room": string,"sort_order": number,"status": Database["public"]['Enums']["scope_status"],"updated_at": string,"warranty_months": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "category": string,"completed_at"?: string | null,"completed_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"deal_id": string,"description": string,"id"?: string,"org_id": string,"planned_cost_cents"?: number | null,"property_id": string,"room": string,"sort_order"?: number,"status"?: Database["public"]['Enums']["scope_status"],"updated_at"?: string,"warranty_months"?: number | null
                  }
                  Update: {
                    "category"?: string,"completed_at"?: string | null,"completed_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"deal_id"?: string,"description"?: string,"id"?: string,"org_id"?: string,"planned_cost_cents"?: number | null,"property_id"?: string,"room"?: string,"sort_order"?: number,"status"?: Database["public"]['Enums']["scope_status"],"updated_at"?: string,"warranty_months"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "scope_items_completed_by_fkey"
      columns: ["completed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "scope_items_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "scope_items_deal_id_org_id_fkey"
      columns: ["deal_id","org_id"]
isOneToOne: false
      referencedRelation: "deals"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "scope_items_deal_id_property_id_fkey"
      columns: ["deal_id","property_id"]
isOneToOne: false
      referencedRelation: "deals"
      referencedColumns: ["id","property_id"]
    },{
      foreignKeyName: "scope_items_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"user_devices": {
                  Row: {
                    "device_hash": string,"first_seen_at": string,"id": string,"last_seen_at": string,"org_id": string,"user_agent": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "device_hash": string,"first_seen_at"?: string,"id"?: string,"last_seen_at"?: string,"org_id": string,"user_agent"?: string | null,"user_id": string
                  }
                  Update: {
                    "device_hash"?: string,"first_seen_at"?: string,"id"?: string,"last_seen_at"?: string,"org_id"?: string,"user_agent"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "user_devices_user_id_org_id_fkey"
      columns: ["user_id","org_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id","org_id"]
    }
                  ]
                },"user_sessions": {
                  Row: {
                    "created_at": string,"device_id": string | null,"id": string,"ip": unknown,"last_seen_at": string,"org_id": string,"revoked_at": string | null,"signed_in_at": string,"user_agent": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"device_id"?: string | null,"id": string,"ip"?: unknown,"last_seen_at"?: string,"org_id": string,"revoked_at"?: string | null,"signed_in_at"?: string,"user_agent"?: string | null,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"device_id"?: string | null,"id"?: string,"ip"?: unknown,"last_seen_at"?: string,"org_id"?: string,"revoked_at"?: string | null,"signed_in_at"?: string,"user_agent"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "user_sessions_device_id_fkey"
      columns: ["device_id"]
isOneToOne: false
      referencedRelation: "user_devices"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "user_sessions_user_id_org_id_fkey"
      columns: ["user_id","org_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id","org_id"]
    }
                  ]
                }
          }
          Views: {
            "crew_properties": {
                  Row: {
                    "access_expires_at": string | null,"address_line1": string,"address_line2": string | null,"assignment_id": string,"baths": number | null,"beds": number | null,"city": string,"county": string | null,"deal_id": string,"org_id": string,"postal_code": string,"property_id": string,"sqft": number | null,"state": string,"year_built": number | null
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "deal_assignments_deal_id_org_id_fkey"
      columns: ["deal_id","org_id"]
isOneToOne: false
      referencedRelation: "deals"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "deal_assignments_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"scope_item_checklist": {
                  Row: {
                    "category": string,"completed_at": string | null,"deal_id": string,"description": string,"id": string,"org_id": string,"property_id": string,"room": string,"sort_order": number,"status": Database["public"]['Enums']["scope_status"],"updated_at": string,"warranty_months": number | null
                  }
                  ComputedFields: never
                  Insert: {
                           "category"?: string | null,"completed_at"?: string | null,"deal_id"?: string | null,"description"?: string | null,"id"?: string | null,"org_id"?: string | null,"property_id"?: string | null,"room"?: string | null,"sort_order"?: number | null,"status"?: Database["public"]['Enums']["scope_status"] | null,"updated_at"?: string | null,"warranty_months"?: number | null
                         }
                        Update: {
                           "category"?: string | null,"completed_at"?: string | null,"deal_id"?: string | null,"description"?: string | null,"id"?: string | null,"org_id"?: string | null,"property_id"?: string | null,"room"?: string | null,"sort_order"?: number | null,"status"?: Database["public"]['Enums']["scope_status"] | null,"updated_at"?: string | null,"warranty_months"?: number | null
                         }
                        Relationships: [
                    {
      foreignKeyName: "scope_items_deal_id_org_id_fkey"
      columns: ["deal_id","org_id"]
isOneToOne: false
      referencedRelation: "deals"
      referencedColumns: ["id","org_id"]
    },{
      foreignKeyName: "scope_items_deal_id_property_id_fkey"
      columns: ["deal_id","property_id"]
isOneToOne: false
      referencedRelation: "deals"
      referencedColumns: ["id","property_id"]
    },{
      foreignKeyName: "scope_items_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Functions: {
            "admin_scope_item_costs":
{ Args: { "p_deal_id": string }; Returns: {
              "planned_cost_cents": number,"scope_item_id": string
            }[]
                           },
"approve_extraction":
{ Args: { "p_extraction_id": string,"p_flags_reviewed"?: boolean }; Returns: string
                           },
"claim_extraction_jobs":
{ Args: { "p_document_id"?: string,"p_limit"?: number }; Returns: {
              "attempts": number,"id": string,"org_id": string
            }[]
                           },
"deal_contacts":
{ Args: { "p_deal_id": string }; Returns: {
              "email": string,"full_name": string,"phone": string,"role": Database["public"]['Enums']["assignment_role"]
            }[]
                           },
"end_expired_crew_access":
{ Args: Record<PropertyKey, never>; Returns: {
              "access_expires_at": string,"assignment_id": string,"deal_id": string,"org_id": string,"profile_id": string
            }[]
                           },
"record_extraction":
{ Args: { "p_classifier_model_id": string,"p_doc_type_detected": Database["public"]['Enums']["extraction_doc_type"],"p_document_id": string,"p_fields": Json,"p_flags": Json,"p_id"?: string,"p_model_id": string,"p_page_end": number,"p_page_start": number,"p_rent_schedule_detected": boolean,"p_run_id"?: string,"p_schema_version": string }; Returns: string
                           },
"reject_extraction":
{ Args: { "p_extraction_id": string,"p_reason": string }; Returns: undefined
                           },
"requeue_extraction":
{ Args: { "p_document_id": string }; Returns: boolean
                           },
"revoke_user_sessions":
{ Args: { "p_user_id": string }; Returns: number
                           },
"update_extraction_fields":
{ Args: { "p_extraction_id": string,"p_fields": Json }; Returns: Database["public"]['Enums']["extraction_validation_status"]
                           }
          }
          Enums: {
            "assignment_role": "agent"|"crew","deal_stage": "reserved"|"financing_preapproved"|"under_contract"|"renovation"|"leased"|"appraisal"|"clear_to_close"|"closed"|"managed","document_audience": "internal"|"investor"|"lender"|"crew","document_source": "crew"|"admin"|"agent"|"investor","document_type": "purchase_contract"|"estimated_closing_statement"|"closing_statement"|"appraisal"|"inspection"|"insurance"|"lease"|"entity_document"|"proof_of_funds"|"preapproval"|"w9"|"tax"|"owner_statement"|"other","entity_role": "owner"|"co_owner"|"viewer","entity_type": "individual"|"joint"|"llc"|"trust"|"sdira","extraction_doc_type": "alta_settlement"|"hud1"|"closing_disclosure"|"appraisal_1004_1007"|"urar_uad36"|"owner_statement"|"other","extraction_review_status": "pending"|"needs_review"|"approved"|"rejected"|"superseded","extraction_status": "not_started"|"queued"|"processing"|"extracted"|"failed"|"skipped","extraction_validation_status": "not_run"|"passed"|"failed","file_scan_result": "clean"|"infected"|"error","invitation_status": "pending_approval"|"sent"|"accepted"|"revoked","milestone_party": "investor"|"agent"|"company"|"crew"|"lender"|"title_company"|"property_manager","milestone_status": "pending"|"current"|"done"|"skipped","org_role": "admin"|"agent"|"crew"|"investor","photo_phase": "before"|"during"|"after","property_system": "roof"|"hvac"|"water_heater"|"electrical"|"plumbing"|"appliances"|"other","recovery_method": "recovery_code"|"admin_phone","request_reject_reason": "incomplete"|"wrong_document"|"illegible"|"expired"|"prohibited_content"|"other","request_status": "open"|"submitted"|"approved"|"rejected","scan_status": "pending"|"clean"|"infected"|"rejected","scope_status": "planned"|"in_progress"|"done"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            "assignment_role": ["agent", "crew"],"deal_stage": ["reserved", "financing_preapproved", "under_contract", "renovation", "leased", "appraisal", "clear_to_close", "closed", "managed"],"document_audience": ["internal", "investor", "lender", "crew"],"document_source": ["crew", "admin", "agent", "investor"],"document_type": ["purchase_contract", "estimated_closing_statement", "closing_statement", "appraisal", "inspection", "insurance", "lease", "entity_document", "proof_of_funds", "preapproval", "w9", "tax", "owner_statement", "other"],"entity_role": ["owner", "co_owner", "viewer"],"entity_type": ["individual", "joint", "llc", "trust", "sdira"],"extraction_doc_type": ["alta_settlement", "hud1", "closing_disclosure", "appraisal_1004_1007", "urar_uad36", "owner_statement", "other"],"extraction_review_status": ["pending", "needs_review", "approved", "rejected", "superseded"],"extraction_status": ["not_started", "queued", "processing", "extracted", "failed", "skipped"],"extraction_validation_status": ["not_run", "passed", "failed"],"file_scan_result": ["clean", "infected", "error"],"invitation_status": ["pending_approval", "sent", "accepted", "revoked"],"milestone_party": ["investor", "agent", "company", "crew", "lender", "title_company", "property_manager"],"milestone_status": ["pending", "current", "done", "skipped"],"org_role": ["admin", "agent", "crew", "investor"],"photo_phase": ["before", "during", "after"],"property_system": ["roof", "hvac", "water_heater", "electrical", "plumbing", "appliances", "other"],"recovery_method": ["recovery_code", "admin_phone"],"request_reject_reason": ["incomplete", "wrong_document", "illegible", "expired", "prohibited_content", "other"],"request_status": ["open", "submitted", "approved", "rejected"],"scan_status": ["pending", "clean", "infected", "rejected"],"scope_status": ["planned", "in_progress", "done"]
          }
        }
} as const
