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
          usage_counted: boolean
          submitted_by_member_id: string | null
        }
        Insert: Record<string, never>
        Update: Record<string, never>
        Relationships: []
      }
      usage_logs: {
        Row: {
          workspace_id: string
          month_year: string
          receipts_processed: number
        }
        Insert: Record<string, never>
        Update: {
          receipts_processed?: number
        }
        Relationships: []
      }
      purchase_analyses: {
        Row: {
          id: string
          workspace_id: string
          receipt_ids: string[]
        }
        Insert: Record<string, never>
        Update: {
          receipt_ids?: string[]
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

function getDatabaseStatus(error: { code?: string, status?: number, message?: string }) {
  if (error.code === '23503') {
    return {
      statusCode: 409,
      statusMessage: 'This receipt is referenced by remaining audit or analysis data.'
    }
  }
  if (error.code === '23505') {
    return {
      statusCode: 409,
      statusMessage: 'The receipt conflicts with existing audit data.'
    }
  }
  if (error.code === 'PGRST301' || error.code === '42501') {
    return {
      statusCode: 403,
      statusMessage: 'The database denied permission to delete this receipt.'
    }
  }
  return {
    statusCode: 503,
    statusMessage: 'The receipt deletion service is temporarily unavailable.'
  }
}

async function removeReceiptFromAnalyses(
  supabase: ReturnType<typeof serverSupabaseServiceRole<ReceiptDeleteDatabase>>,
  workspaceId: string,
  receiptId: string
) {
  const { data: analyses, error } = await supabase
    .from('purchase_analyses')
    .select('id, receipt_ids')
    .eq('workspace_id', workspaceId)
    .contains('receipt_ids', [receiptId])

  if (error || !analyses) {
    return error
  }

  for (const analysis of analyses) {
    const { error: updateError } = await supabase
      .from('purchase_analyses')
      .update({
        receipt_ids: (analysis.receipt_ids || []).filter(id => id !== receiptId)
      })
      .eq('id', analysis.id)
      .eq('workspace_id', workspaceId)

    if (updateError) {
      return updateError
    }
  }
  return null
}

async function decrementReceiptUsage(
  supabase: ReturnType<typeof serverSupabaseServiceRole<ReceiptDeleteDatabase>>,
  receipt: ReceiptDeleteDatabase['public']['Tables']['receipts']['Row']
) {
  if (!receipt.usage_counted) {
    return null
  }

  const monthYear = String(receipt.transaction_date || '').slice(0, 7)
  if (!monthYear) {
    return null
  }

  const { data: usageLog, error: usageError } = await supabase
    .from('usage_logs')
    .select('receipts_processed')
    .eq('workspace_id', receipt.workspace_id)
    .eq('month_year', monthYear)
    .maybeSingle()

  if (usageError) {
    return usageError
  }
  if (!usageLog) {
    return null
  }

  const remaining = Math.max(0, usageLog.receipts_processed - 1)
  if (remaining === 0) {
    const { error: deleteError } = await supabase
      .from('usage_logs')
      .delete()
      .eq('workspace_id', receipt.workspace_id)
      .eq('month_year', monthYear)
    return deleteError
  }

  const { error: updateError } = await supabase
    .from('usage_logs')
    .update({ receipts_processed: remaining })
    .eq('workspace_id', receipt.workspace_id)
    .eq('month_year', monthYear)
  return updateError
}

export default defineEventHandler(async (event) => {
  let user
  try {
    user = await serverSupabaseUser(event)
  } catch {
    throw createError({
      statusCode: 503,
      statusMessage: 'Authentication service is temporarily unavailable.'
    })
  }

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
  let workspace
  let workspaceError
  try {
    const result = await supabase
      .from('workspaces')
      .select('id, owner_id')
      .eq('id', workspaceId)
      .eq('owner_id', user.sub)
      .maybeSingle()
    workspace = result.data
    workspaceError = result.error
  } catch {
    workspaceError = { message: 'Database connection failed.' }
  }

  if (workspaceError) {
    throw createError(getDatabaseStatus(workspaceError))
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
    throw createError(getDatabaseStatus(receiptError))
  }

  if (!receipt) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Receipt not found in this workspace.'
    })
  }

  const { data: deletedReceipt, error: deleteError } = await supabase
    .from('receipts')
    .delete()
    .eq('id', receiptId)
    .eq('workspace_id', workspaceId)
    .select('id')
    .maybeSingle()

  if (deleteError) {
    throw createError(getDatabaseStatus(deleteError))
  }
  if (!deletedReceipt) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Receipt not found in this workspace.'
    })
  }

  // Optional audit, usage, and storage cleanup must never turn a successful
  // receipt delete into an HTTP 500. These failures are logged for follow-up.
  const analysisCleanupError = await removeReceiptFromAnalyses(
    supabase,
    workspaceId,
    receiptId
  )
  if (analysisCleanupError) {
    console.error('Receipt deleted but purchase analysis cleanup failed.', {
      receiptId,
      workspaceId,
      error: analysisCleanupError.message
    })
  }

  const usageCleanupError = await decrementReceiptUsage(supabase, receipt)
  if (usageCleanupError) {
    console.error('Receipt deleted but usage cleanup failed.', {
      receiptId,
      workspaceId,
      error: usageCleanupError.message
    })
  }

  if (receipt.drive_file_url) {
    const storagePath = receiptStoragePath(receipt.drive_file_url)

    if (storagePath) {
      try {
        const { error: storageError } = await supabase.storage
          .from('receipts')
          .remove([storagePath])

        if (storageError && !isNotFoundStorageError(storageError)) {
          console.error('Receipt row deleted but storage cleanup failed.', {
            receiptId,
            workspaceId,
            error: storageError.message
          })
        }
      } catch (error) {
        console.error('Receipt row deleted but storage cleanup threw.', {
          receiptId,
          workspaceId,
          error: error instanceof Error ? error.message : String(error)
        })
      }
    }
  }

  queueReceiptSheetsSync(event, 'delete', receipt)

  return { success: true }
})
