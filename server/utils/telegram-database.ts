export type TelegramDatabase = {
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
    }
    Views: Record<string, never>
    Functions: Record<string, never>
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}
