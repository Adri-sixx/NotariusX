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

const DELETE_STEP_TIMEOUT_MS = 7000

async function withDeleteTimeout<T>(
  label: string,
  operation: (signal: AbortSignal) => PromiseLike<T> | T,
  timeoutMs = DELETE_STEP_TIMEOUT_MS
) {
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined

  try {
    return await Promise.race([
      Promise.resolve(operation(controller.signal)),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort()
          reject(new Error(`Delete receipt timeout: ${label}`))
        }, timeoutMs)
      })
    ])
  } finally {
    if (timer) {
      clearTimeout(timer)
    }
  }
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
  console.log('[delete-receipt] cleanup purchase analyses')
  const { data: analyses, error } = await withDeleteTimeout(
    'purchase analysis query',
    signal => supabase
      .from('purchase_analyses')
      .select('id, receipt_ids')
      .eq('workspace_id', workspaceId)
      .contains('receipt_ids', [receiptId])
      .abortSignal(signal)
  )

  if (error || !analyses) {
    return error
  }

  for (const analysis of analyses) {
    const { error: updateError } = await withDeleteTimeout(
      'purchase analysis update',
      signal => supabase
        .from('purchase_analyses')
        .update({
          receipt_ids: (analysis.receipt_ids || []).filter(id => id !== receiptId)
        })
        .eq('id', analysis.id)
        .eq('workspace_id', workspaceId)
        .abortSignal(signal)
    )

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

  console.log('[delete-receipt] cleanup usage log')
  const { data: usageLog, error: usageError } = await withDeleteTimeout(
    'usage log query',
    signal => supabase
      .from('usage_logs')
      .select('receipts_processed')
      .eq('workspace_id', receipt.workspace_id)
      .eq('month_year', monthYear)
      .abortSignal(signal)
      .maybeSingle()
  )

  if (usageError) {
    return usageError
  }
  if (!usageLog) {
    return null
  }

  const remaining = Math.max(0, usageLog.receipts_processed - 1)
  if (remaining === 0) {
    const { error: deleteError } = await withDeleteTimeout(
      'usage log delete',
      signal => supabase
        .from('usage_logs')
        .delete()
        .eq('workspace_id', receipt.workspace_id)
        .eq('month_year', monthYear)
        .abortSignal(signal)
    )
    return deleteError
  }

  const { error: updateError } = await withDeleteTimeout(
    'usage log update',
    signal => supabase
      .from('usage_logs')
      .update({ receipts_processed: remaining })
      .eq('workspace_id', receipt.workspace_id)
      .eq('month_year', monthYear)
      .abortSignal(signal)
  )
  return updateError
}

export default defineEventHandler(async (event) => {
  console.log('[delete-receipt] start')
  let user
  try {
    console.log('[delete-receipt] auth check')
    user = await withDeleteTimeout('auth check', () => serverSupabaseUser(event), 5000)
  } catch (error) {
    console.error('[delete-receipt] auth failed', {
      error: error instanceof Error ? error.message : String(error)
    })
    throw createError({
      statusCode: 503,
      statusMessage: 'Authentication service is temporarily unavailable.'
    })
  }

  if (typeof user?.sub !== 'string') {
    console.warn('[delete-receipt] auth missing user')
    throw createError({
      statusCode: 401,
      statusMessage: 'Sign in to delete a receipt.'
    })
  }

  const receiptId = getRouterParam(event, 'id')
  console.log('[delete-receipt] read request body')
  let body: ReceiptDeleteBody | null
  try {
    body = await withDeleteTimeout(
      'read request body',
      () => readBody<ReceiptDeleteBody | null>(event),
      3000
    )
  } catch (error) {
    console.error('[delete-receipt] request body timeout', {
      error: error instanceof Error ? error.message : String(error)
    })
    throw createError({ statusCode: 400, statusMessage: 'The delete request body could not be read.' })
  }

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
    console.log('[delete-receipt] query workspace')
    const result = await withDeleteTimeout('workspace ownership query', signal =>
      supabase
        .from('workspaces')
        .select('id, owner_id')
        .eq('id', workspaceId)
        .eq('owner_id', user.sub)
        .abortSignal(signal)
        .maybeSingle()
    )
    workspace = result.data
    workspaceError = result.error
  } catch (error) {
    console.error('[delete-receipt] workspace query failed', {
      error: error instanceof Error ? error.message : String(error)
    })
    workspaceError = { message: 'Database connection timed out.' }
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

  console.log('[delete-receipt] query receipt')
  let receipt
  let receiptError
  try {
    const result = await withDeleteTimeout('receipt lookup', signal =>
      supabase
        .from('receipts')
        .select('*')
        .eq('id', receiptId)
        .eq('workspace_id', workspaceId)
        .abortSignal(signal)
        .maybeSingle()
    )
    receipt = result.data
    receiptError = result.error
  } catch (error) {
    console.error('[delete-receipt] receipt query timeout', {
      error: error instanceof Error ? error.message : String(error)
    })
    throw createError({ statusCode: 504, statusMessage: 'Receipt lookup timed out.' })
  }

  if (receiptError) {
    throw createError(getDatabaseStatus(receiptError))
  }

  if (!receipt) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Receipt not found in this workspace.'
    })
  }

  console.log('[delete-receipt] delete row')
  let deletedReceipt
  let deleteError
  try {
    const result = await withDeleteTimeout('receipt delete', signal =>
      supabase
        .from('receipts')
        .delete()
        .eq('id', receiptId)
        .eq('workspace_id', workspaceId)
        .select('id')
        .abortSignal(signal)
        .maybeSingle()
    )
    deletedReceipt = result.data
    deleteError = result.error
  } catch (error) {
    console.error('[delete-receipt] delete row timeout', {
      error: error instanceof Error ? error.message : String(error)
    })
    throw createError({ statusCode: 504, statusMessage: 'Receipt delete timed out.' })
  }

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
  try {
    const analysisCleanupError = await removeReceiptFromAnalyses(
      supabase,
      workspaceId,
      receiptId
    )
    if (analysisCleanupError) {
      console.error('[delete-receipt] purchase analysis cleanup failed', {
        receiptId,
        error: analysisCleanupError.message
      })
    }
  } catch (error) {
    console.error('[delete-receipt] purchase analysis cleanup timeout', {
      receiptId,
      error: error instanceof Error ? error.message : String(error)
    })
  }

  try {
    const usageCleanupError = await decrementReceiptUsage(supabase, receipt)
    if (usageCleanupError) {
      console.error('[delete-receipt] usage cleanup failed', {
        receiptId,
        error: usageCleanupError.message
      })
    }
  } catch (error) {
    console.error('[delete-receipt] usage cleanup timeout', {
      receiptId,
      error: error instanceof Error ? error.message : String(error)
    })
  }

  if (receipt.drive_file_url) {
    const storagePath = receiptStoragePath(receipt.drive_file_url)

    if (storagePath) {
      console.log('[delete-receipt] cleanup storage')
      try {
        const { error: storageError } = await withDeleteTimeout(
          'storage cleanup',
          () => supabase.storage
            .from('receipts')
            .remove([storagePath]),
          5000
        )

        if (storageError && !isNotFoundStorageError(storageError)) {
          console.error('[delete-receipt] storage cleanup failed', {
            receiptId,
            error: storageError.message
          })
        } else {
          console.log('[delete-receipt] storage cleanup complete')
        }
      } catch (error) {
        console.error('[delete-receipt] storage cleanup timeout', {
          receiptId,
          error: error instanceof Error ? error.message : String(error)
        })
      }
    }
  }

  queueReceiptSheetsSync(event, 'delete', receipt)

  console.log('[delete-receipt] complete')
  return { success: true }
})
