export type TeamMemberDatabase = {
  public: {
    Tables: {
      workspaces: {
        Row: { id: string, owner_id: string }
        Insert: Record<string, never>
        Update: Record<string, never>
        Relationships: []
      }
      members: {
        Row: {
          id: string
          workspace_id: string
          name: string
          phone_number: string | null
          role: string
          is_active: boolean
          submit_token: string
          created_at: string
        }
        Insert: {
          id?: string
          workspace_id: string
          name: string
          phone_number: string | null
          role: 'member'
          is_active: boolean
          submit_token: string
          created_at?: string
        }
        Update: {
          id?: string
          workspace_id?: string
          name?: string
          phone_number?: string | null
          role?: string
          is_active?: boolean
          submit_token?: string
          created_at?: string
        }
        Relationships: []
      }
    }
    Views: Record<string, never>
    Functions: Record<string, never>
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}
