import { serverSupabaseServiceRole, serverSupabaseUser } from '#supabase/server'
import {
  computePurchaseMetrics,
  generatePurchaseInsight,
  type IntelligenceReceipt
} from '../../utils/purchase-intelligence'

type IntelligenceDatabase = {
  public: {
    Tables: {
      workspaces: {
        Row: { id: string, owner_id: string }
        Insert: Record<string, never>
        Update: Record<string, never>
        Relationships: []
      }
      receipts: {
        Row: IntelligenceReceipt
        Insert: Record<string, never>
        Update: Record<string, never>
        Relationships: []
      }
      purchase_analyses: {
        Row: {
          id: string
          workspace_id: string
          created_by: string
          title: string
          prompt: string
          receipt_ids: string[]
          computed_metrics: Record<string, unknown>
          ai_insight: string
          created_at: string
        }
        Insert: {
          workspace_id: string
          created_by: string
          title: string
          prompt: string
          receipt_ids: string[]
          computed_metrics: Record<string, unknown>
          ai_insight: string
        }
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

type AnalyzeBody = {
  workspace_id?: unknown
  receipt_ids?: unknown
  prompt?: unknown
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export default defineEventHandler(async (event) => {
  const user = await serverSupabaseUser(event)

  if (typeof user?.sub !== 'string') {
    throw createError({
      statusCode: 401,
      statusMessage: 'Sign in to analyze purchases.'
    })
  }

  const body = await readBody<AnalyzeBody | null>(event)
  const workspaceId = typeof body?.workspace_id === 'string'
    ? body.workspace_id.trim()
    : ''
  const prompt = typeof body?.prompt === 'string' ? body.prompt.trim() : ''
  const receiptIds = Array.isArray(body?.receipt_ids)
    ? body.receipt_ids.filter((id): id is string =>
        typeof id === 'string' && uuidPattern.test(id)
      )
    : []

  if (!workspaceId || !prompt || receiptIds.length === 0) {
    throw createError({
      statusCode: 400,
      statusMessage: 'A workspace_id, prompt, and at least one receipt_id are required.'
    })
  }

  if (prompt.length > 2000) {
    throw createError({
      statusCode: 400,
      statusMessage: 'The prompt is too long.'
    })
  }

  if (
    (Array.isArray(body?.receipt_ids) && body.receipt_ids.length !== receiptIds.length)
    || new Set(receiptIds).size !== receiptIds.length
  ) {
    throw createError({
      statusCode: 400,
      statusMessage: 'receipt_ids must contain unique valid UUIDs.'
    })
  }

  const supabase = serverSupabaseServiceRole<IntelligenceDatabase>(event)
  const { data: workspace, error: workspaceError } = await supabase
    .from('workspaces')
    .select('id, owner_id')
    .eq('id', workspaceId)
    .eq('owner_id', user.sub)
    .maybeSingle()

  if (workspaceError) {
    throw createError({ statusCode: 500, statusMessage: workspaceError.message })
  }

  if (!workspace) {
    throw createError({
      statusCode: 403,
      statusMessage: 'The workspace_id does not belong to this account.'
    })
  }

  const { data: receipts, error: receiptError } = await supabase
    .from('receipts')
    .select(
      'id, workspace_id, merchant_name, receipt_number, transaction_date, transaction_time, total_amount, tax_amount, currency_code, category, notes, status, created_at'
    )
    .eq('workspace_id', workspaceId)
    .in('id', receiptIds)

  if (receiptError) {
    throw createError({ statusCode: 500, statusMessage: receiptError.message })
  }

  if (!receipts || receipts.length !== receiptIds.length) {
    throw createError({
      statusCode: 403,
      statusMessage: 'One or more receipts do not belong to this workspace.'
    })
  }

  const orderedReceipts = receiptIds
    .map(id => receipts.find(receipt => receipt.id === id))
    .filter((receipt): receipt is IntelligenceReceipt => Boolean(receipt))
  const computedMetrics = computePurchaseMetrics(orderedReceipts)
  let aiInsight: string

  try {
    aiInsight = await generatePurchaseInsight(
      event,
      prompt,
      computedMetrics,
      orderedReceipts
    )
  } catch (error) {
    const message = error instanceof Error ? error.message : 'OpenAI request failed.'
    throw createError({ statusCode: 502, statusMessage: message })
  }

  const title = prompt.length > 80 ? `${prompt.slice(0, 77)}...` : prompt
  const { data: analysis, error: insertError } = await supabase
    .from('purchase_analyses')
    .insert({
      workspace_id: workspaceId,
      created_by: user.sub,
      title,
      prompt,
      receipt_ids: receiptIds,
      computed_metrics: computedMetrics,
      ai_insight: aiInsight
    })
    .select('*')
    .single()

  if (insertError) {
    throw createError({ statusCode: 500, statusMessage: insertError.message })
  }

  return { analysis }
})
