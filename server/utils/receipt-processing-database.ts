export type ReceiptProcessingDatabase = {
  public: {
    Tables: {
      workspaces: {
        Row: {
          id: string
          business_name: string
        }
        Insert: {
          id?: string
          business_name: string
        }
        Update: {
          id?: string
          business_name?: string
        }
        Relationships: []
      }
      members: {
        Row: {
          id: string
          workspace_id: string
          name: string
          phone_number: string | null
        }
        Insert: {
          id?: string
          workspace_id: string
          name: string
          phone_number?: string | null
        }
        Update: {
          id?: string
          workspace_id?: string
          name?: string
          phone_number?: string | null
        }
        Relationships: []
      }
      receipts: {
        Row: {
          id: string
          workspace_id: string
          member_id: string | null
          merchant_name: string
          receipt_number?: string | null
          transaction_date: string
          transaction_time?: string | null
          total_amount: number
          tax_amount: number
          currency_code: string
          category: string
          notes?: string | null
          drive_file_url: string | null
          status: string
          created_at: string
          usage_counted: boolean
        }
        Insert: {
          id?: string
          workspace_id: string
          member_id?: string | null
          merchant_name: string
          receipt_number?: string | null
          transaction_date: string
          transaction_time?: string | null
          total_amount: number
          tax_amount: number
          currency_code: string
          category: string
          notes?: string | null
          drive_file_url?: string | null
          status?: string
          created_at?: string
          usage_counted?: boolean
        }
        Update: {
          id?: string
          workspace_id?: string
          member_id?: string | null
          merchant_name?: string
          receipt_number?: string | null
          transaction_date?: string
          transaction_time?: string | null
          total_amount?: number
          tax_amount?: number
          currency_code?: string
          category?: string
          notes?: string | null
          drive_file_url?: string | null
          status?: string
          created_at?: string
          usage_counted?: boolean
        }
        Relationships: []
      }
      usage_logs: {
        Row: {
          workspace_id: string
          month_year: string
          receipts_processed: number
        }
        Insert: {
          workspace_id: string
          month_year: string
          receipts_processed: number
        }
        Update: {
          workspace_id?: string
          month_year?: string
          receipts_processed?: number
        }
        Relationships: []
      }
    }
    Views: Record<string, never>
    Functions: {
      record_receipt_usage: {
        Args: {
          p_receipt_id: string
          p_workspace_id: string
          p_month_year: string
        }
        Returns: boolean
      }
    }
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}
