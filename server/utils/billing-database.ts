export type BillingDatabase = {
  public: {
    Tables: {
      workspaces: {
        Row: {
          id: string
          owner_id: string
          business_name: string
          subscription_status: string | null
          plan_tier: string | null
          midtrans_order_id: string | null
          created_at: string
        }
        Insert: {
          id?: string
          owner_id: string
          business_name: string
          subscription_status?: string | null
          plan_tier?: string | null
          midtrans_order_id?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          owner_id?: string
          business_name?: string
          subscription_status?: string | null
          plan_tier?: string | null
          midtrans_order_id?: string | null
          created_at?: string
        }
        Relationships: []
      }
      billing_transactions: {
        Row: {
          workspace_id: string
          midtrans_order_id: string
          plan_tier: string
          amount: number
          currency: string
          status: string
          snap_token: string | null
          midtrans_transaction_id: string | null
          payment_type: string | null
          fraud_status: string | null
          settlement_time: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          workspace_id: string
          midtrans_order_id: string
          plan_tier: string
          amount: number
          currency?: string
          status?: string
          snap_token?: string | null
          midtrans_transaction_id?: string | null
          payment_type?: string | null
          fraud_status?: string | null
          settlement_time?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          workspace_id?: string
          midtrans_order_id?: string
          plan_tier?: string
          amount?: number
          currency?: string
          status?: string
          snap_token?: string | null
          midtrans_transaction_id?: string | null
          payment_type?: string | null
          fraud_status?: string | null
          settlement_time?: string | null
          created_at?: string
          updated_at?: string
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
