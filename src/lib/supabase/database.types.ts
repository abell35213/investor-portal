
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
            [_ in never]: never
          }
          Functions: {
            "revoke_user_sessions":
{ Args: { "p_user_id": string }; Returns: number
                           }
          }
          Enums: {
            "entity_role": "owner"|"co_owner"|"viewer","entity_type": "individual"|"joint"|"llc"|"trust"|"sdira","invitation_status": "pending_approval"|"sent"|"accepted"|"revoked","org_role": "admin"|"agent"|"crew"|"investor","recovery_method": "recovery_code"|"admin_phone"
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
            "entity_role": ["owner", "co_owner", "viewer"],"entity_type": ["individual", "joint", "llc", "trust", "sdira"],"invitation_status": ["pending_approval", "sent", "accepted", "revoked"],"org_role": ["admin", "agent", "crew", "investor"],"recovery_method": ["recovery_code", "admin_phone"]
          }
        }
} as const
