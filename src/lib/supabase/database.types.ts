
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
            "audit_log": {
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
                    "closed_on": string | null,"contract_price_cents": number | null,"created_at": string,"created_by": string | null,"entity_id": string,"id": string,"org_id": string,"property_id": string,"reserved_on": string | null,"stage": Database["public"]['Enums']["deal_stage"],"stage_entered_at": string,"target_close_date": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "closed_on"?: string | null,"contract_price_cents"?: number | null,"created_at"?: string,"created_by"?: string | null,"entity_id": string,"id"?: string,"org_id": string,"property_id": string,"reserved_on"?: string | null,"stage"?: Database["public"]['Enums']["deal_stage"],"stage_entered_at"?: string,"target_close_date"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "closed_on"?: string | null,"contract_price_cents"?: number | null,"created_at"?: string,"created_by"?: string | null,"entity_id"?: string,"id"?: string,"org_id"?: string,"property_id"?: string,"reserved_on"?: string | null,"stage"?: Database["public"]['Enums']["deal_stage"],"stage_entered_at"?: string,"target_close_date"?: string | null,"updated_at"?: string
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
                    "created_at": string,"id": string,"name": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"name": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"name"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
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
                }
          }
          Functions: {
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
"revoke_user_sessions":
{ Args: { "p_user_id": string }; Returns: number
                           }
          }
          Enums: {
            "assignment_role": "agent"|"crew","deal_stage": "reserved"|"financing_preapproved"|"under_contract"|"renovation"|"leased"|"appraisal"|"clear_to_close"|"closed"|"managed","entity_role": "owner"|"co_owner"|"viewer","entity_type": "individual"|"joint"|"llc"|"trust"|"sdira","invitation_status": "pending_approval"|"sent"|"accepted"|"revoked","milestone_party": "investor"|"agent"|"company"|"crew"|"lender"|"title_company"|"property_manager","milestone_status": "pending"|"current"|"done"|"skipped","org_role": "admin"|"agent"|"crew"|"investor","recovery_method": "recovery_code"|"admin_phone"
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
            "assignment_role": ["agent", "crew"],"deal_stage": ["reserved", "financing_preapproved", "under_contract", "renovation", "leased", "appraisal", "clear_to_close", "closed", "managed"],"entity_role": ["owner", "co_owner", "viewer"],"entity_type": ["individual", "joint", "llc", "trust", "sdira"],"invitation_status": ["pending_approval", "sent", "accepted", "revoked"],"milestone_party": ["investor", "agent", "company", "crew", "lender", "title_company", "property_manager"],"milestone_status": ["pending", "current", "done", "skipped"],"org_role": ["admin", "agent", "crew", "investor"],"recovery_method": ["recovery_code", "admin_phone"]
          }
        }
} as const
