import { serverSupabaseServiceRole, serverSupabaseUser } from '#supabase/server'
import { queueReceiptSheetsSync } from '../../utils/sheets-sync'

type ReceiptDeleteDatabase = {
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
          drive_file_url: string | null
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

type ReceiptDeleteBody = {
  workspace_id?: unknown
}

function receiptStoragePath(value: string) {
  if (!/^https?:\/\//i.test(value)) {
    return value
  }

  try {
    const url = new URL(value)
    const match = url.pathname.match(
      /\/storage\/v1\/object\/(?:public|sign|authenticated)\/receipts\/(.+)$/
    )

    return match?.[1] ? decodeURIComponent(match[1]) : ''
  } catch {
    return ''
  }
}

function isNotFoundStorageError(error: { statusCode?: string | number, message?: string }) {
  const message = error.message?.toLowerCase() ?? ''

  return error.statusCode === 404
    || error.statusCode === '404'
    || message.includes('not found')
}

export default defineEventHandler(async (event) => {
  const user = await serverSupabaseUser(event)

  if (typeof user?.sub !== 'string') {
    throw createError({
      statusCode: 401,
      statusMessage: 'Sign in to delete a receipt.'
    })
  }

  const receiptId = getRouterParam(event, 'id')
  const body = await readBody<ReceiptDeleteBody | null>(event)

  if (!receiptId || typeof body?.workspace_id !== 'string' || !body.workspace_id.trim()) {
    throw createError({
      statusCode: 400,
      statusMessage: 'A receipt ID and workspace_id are required.'
    })
  }

  const workspaceId = body.workspace_id.trim()
  const supabase = serverSupabaseServiceRole<ReceiptDeleteDatabase>(event)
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

  if (receipt.drive_file_url) {
    const storagePath = receiptStoragePath(receipt.drive_file_url)

    if (!storagePath) {
      throw createError({
        statusCode: 500,
        statusMessage: 'The receipt photo path is invalid.'
      })
    }

    const { error: storageError } = await supabase.storage
      .from('receipts')
      .remove([storagePath])

    if (storageError && !isNotFoundStorageError(storageError)) {
      throw createError({
        statusCode: 500,
        statusMessage: storageError.message
      })
    }
  }

  const { error: deleteError } = await supabase
    .from('receipts')
    .delete()
    .eq('id', receiptId)
    .eq('workspace_id', workspaceId)

  if (deleteError) {
    throw createError({
      statusCode: 500,
      statusMessage: deleteError.message
    })
  }

  queueReceiptSheetsSync(event, 'delete', receipt)

  return { success: true }
})
