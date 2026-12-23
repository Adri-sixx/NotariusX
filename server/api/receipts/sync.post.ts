import { serverSupabaseServiceRole, serverSupabaseUser } from '#supabase/server'
import { syncReceiptToSheets } from '../../utils/sheets-sync'

type ReceiptSyncDatabase = {
  public: {
    Tables: {
      workspaces: {
        Row: { id: string, owner_id: string }
        Insert: Record<string, never>
        Update: Record<string, never>
        Relationships: []
      }
      receipts: {
        Row: {
          id: string
          workspace_id: string
          created_at: string
          transaction_date: string
          transaction_time: string | null
          merchant_name: string
          receipt_number: string | null
          currency_code: string | null
          total_amount: number | string
          tax_amount: number | string | null
          category: string | null
          notes: string | null
          status: string | null
        }
        Insert: Record<string, never>
        Update: Record<string, never>
        Relationships: []
      }
    }
    Views: Record<string, never>
    Functions: Record<string, never>
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}

type ReceiptSyncBody = {
  workspace_id?: unknown
  receipt_id?: unknown
}

export default defineEventHandler(async (event) => {
  const user = await serverSupabaseUser(event)

  if (typeof user?.sub !== 'string') {
    throw createError({
      statusCode: 401,
      statusMessage: 'Sign in to sync a receipt.'
    })
  }

  const body = await readBody<ReceiptSyncBody | null>(event)

  if (
    typeof body?.workspace_id !== 'string'
    || !body.workspace_id.trim()
    || typeof body.receipt_id !== 'string'
    || !body.receipt_id.trim()
  ) {
    throw createError({
      statusCode: 400,
      statusMessage: 'A receipt_id and workspace_id are required.'
    })
  }

  const workspaceId = body.workspace_id.trim()
  const receiptId = body.receipt_id.trim()
  const supabase = serverSupabaseServiceRole<ReceiptSyncDatabase>(event)
  const { data: workspace, error: workspaceError } = await supabase
    .from('workspaces')
    .select('id, owner_id')
    .eq('id', workspaceId)
    .eq('owner_id', user.sub)
    .maybeSingle()

  if (workspaceError) {
    throw createError({
      statusCode: 500,
      statusMessage: workspaceError.message
    })
  }

  if (!workspace) {
    throw createError({
      statusCode: 403,
      statusMessage: 'The workspace_id does not belong to this account.'
    })
  }

  const { data: receipt, error: receiptError } = await supabase
    .from('receipts')
    .select('*')
    .eq('id', receiptId)
    .eq('workspace_id', workspaceId)
    .maybeSingle()

  if (receiptError) {
    throw createError({
      statusCode: 500,
      statusMessage: receiptError.message
    })
  }

  if (!receipt) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Receipt not found in this workspace.'
    })
  }

  const synced = await syncReceiptToSheets(event, 'upsert', receipt)

  return { synced }
})
