import { serverSupabaseServiceRole, serverSupabaseUser } from '#supabase/server'
import { queueReceiptSheetsSync } from '../../utils/sheets-sync'

type ReceiptPatchDatabase = {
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
          merchant_name: string
          receipt_number: string | null
          total_amount: number
          tax_amount: number
          currency_code: string
          category: string
          notes: string | null
          drive_file_url: string | null
          transaction_date: string
          transaction_time: string | null
          tax_or_service: number | string | null
          status: string | null
          created_at: string
        }
        Insert: Record<string, never>
        Update: {
          merchant_name?: string
          receipt_number?: string | null
          total_amount?: number
          tax_amount?: number
          currency_code?: string
          category?: string
          notes?: string | null
          drive_file_url?: string | null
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

type ReceiptPatchBody = {
  workspace_id?: unknown
  merchant_name?: unknown
  receipt_number?: unknown
  total_amount?: unknown
  tax_amount?: unknown
  currency_code?: unknown
  category?: unknown
  notes?: unknown
}

function getJakartaDateKey(value: string) {
  const date = new Date(value)

  if (Number.isNaN(date.getTime())) {
    return null
  }

  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date)
  const getPart = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find(part => part.type === type)?.value
  const year = getPart('year')
  const month = getPart('month')
  const day = getPart('day')

  return year && month && day ? `${year}-${month}-${day}` : null
}

function parseOptionalText(value: unknown) {
  if (value === null) {
    return null
  }

  if (typeof value !== 'string') {
    throw createError({
      statusCode: 400,
      statusMessage: 'Optional text fields must be strings or null.'
    })
  }

  return value.trim() || null
}

function parseNonNegativeNumber(value: unknown, field: string) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw createError({
      statusCode: 400,
      statusMessage: `${field} must be a valid non-negative number.`
    })
  }

  return value
}

export default defineEventHandler(async (event) => {
  const user = await serverSupabaseUser(event)

  if (typeof user?.sub !== 'string') {
    throw createError({
      statusCode: 401,
      statusMessage: 'Sign in to edit a receipt.'
    })
  }

  const receiptId = getRouterParam(event, 'id')
  const body = await readBody<ReceiptPatchBody | null>(event)

  if (!receiptId || typeof body?.workspace_id !== 'string' || !body.workspace_id.trim()) {
    throw createError({
      statusCode: 400,
      statusMessage: 'A receipt ID and workspace_id are required.'
    })
  }

  const workspaceId = body.workspace_id.trim()
  const merchantName = typeof body.merchant_name === 'string'
    ? body.merchant_name.trim()
    : ''
  const category = typeof body.category === 'string'
    ? body.category.trim()
    : ''
  const currencyCode = typeof body.currency_code === 'string'
    ? body.currency_code.trim().toUpperCase()
    : ''

  if (!merchantName || !category || !/^[A-Z]{3}$/.test(currencyCode)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Merchant, category, and a three-letter currency code are required.'
    })
  }

  const supabase = serverSupabaseServiceRole<ReceiptPatchDatabase>(event)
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
    .select('id, workspace_id, created_at')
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

  const createdDate = getJakartaDateKey(receipt.created_at)
  const requestDate = getJakartaDateKey(new Date().toISOString())

  if (!createdDate || createdDate !== requestDate) {
    throw createError({
      statusCode: 423,
      statusMessage: 'Receipt editing is locked after the same calendar day in Asia/Jakarta.'
    })
  }

  const { data: updatedReceipt, error: updateError } = await supabase
    .from('receipts')
    .update({
      merchant_name: merchantName,
      receipt_number: parseOptionalText(body.receipt_number),
      total_amount: parseNonNegativeNumber(body.total_amount, 'total_amount'),
      tax_amount: parseNonNegativeNumber(body.tax_amount, 'tax_amount'),
      currency_code: currencyCode,
      category,
      notes: parseOptionalText(body.notes)
    })
    .eq('id', receiptId)
    .eq('workspace_id', workspaceId)
    .select('*')
    .maybeSingle()

  if (updateError) {
    throw createError({
      statusCode: 500,
      statusMessage: updateError.message
    })
  }

  if (!updatedReceipt) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Receipt not found in this workspace.'
    })
  }

  queueReceiptSheetsSync(event, 'upsert', updatedReceipt)

  return { receipt: updatedReceipt }
})
