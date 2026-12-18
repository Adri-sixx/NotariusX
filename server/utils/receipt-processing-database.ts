export type ReceiptProcessingDatabase = {
  public: {
    Tables: {
      telegram_receipt_queue: {
        Row: {
          id: string
          update_id: number
          chat_id: string
          file_id: string
          file_unique_id: string | null
          caption: string | null
          photo_width: number | null
          photo_height: number | null
          status: 'queued' | 'processing' | 'processed' | 'failed'
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          update_id: number
          chat_id: string
          file_id: string
          file_unique_id?: string | null
          caption?: string | null
          photo_width?: number | null
          photo_height?: number | null
          status?: 'queued' | 'processing' | 'processed' | 'failed'
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          update_id?: number
          chat_id?: string
          file_id?: string
          file_unique_id?: string | null
          caption?: string | null
          photo_width?: number | null
          photo_height?: number | null
          status?: 'queued' | 'processing' | 'processed' | 'failed'
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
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
          transaction_date: string
          total_amount: number
          tax_amount: number
          currency_code: string
          category: string
          drive_file_url: string | null
          status: string
          created_at: string
        }
        Insert: {
          id?: string
          workspace_id: string
          member_id?: string | null
          merchant_name: string
          transaction_date: string
          total_amount: number
          tax_amount: number
          currency_code: string
          category: string
          drive_file_url?: string | null
          status?: string
          created_at?: string
        }
        Update: {
          id?: string
          workspace_id?: string
          member_id?: string | null
          merchant_name?: string
          transaction_date?: string
          total_amount?: number
          tax_amount?: number
          currency_code?: string
          category?: string
          drive_file_url?: string | null
          status?: string
          created_at?: string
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
    Functions: Record<string, never>
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}
