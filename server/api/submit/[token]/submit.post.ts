import { readMultipartFormData } from 'h3'
import { serverSupabaseServiceRole } from '#supabase/server'
import { buildReceiptSavePayload, ReceiptValidationError } from '../../../../shared/receipt-validation'

type SubmitDatabase = {
  public: {
    Tables: {
      members: {
        Row: { id: string, workspace_id: string, name: string, is_active: boolean, submit_token: string }
        Insert: Record<string, never>
        Update: Record<string, never>
        Relationships: []
      }
      receipts: {
        Row: Record<string, unknown>
        Insert: Record<string, unknown>
        Update: Record<string, never>
        Relationships: []
      }
    }
    Views: Record<string, never>
    Functions: {
      record_receipt_usage: {
        Args: { p_receipt_id: string, p_workspace_id: string, p_month_year: string }
        Returns: boolean
      }
    }
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}

function textPart(parts: NonNullable<Awaited<ReturnType<typeof readMultipartFormData>>>, name: string) {
  const part = parts.find(item => item.name === name)
  return part ? new TextDecoder().decode(part.data).trim() : ''
}

export default defineEventHandler(async (event) => {
  const token = getRouterParam(event, 'token')?.trim()
  const supabase = serverSupabaseServiceRole<SubmitDatabase>(event)
  const { data: member, error } = await supabase
    .from('members')
    .select('id, workspace_id, name, is_active, submit_token')
    .eq('submit_token', token || '')
    .maybeSingle()

  if (error) {
    throw createError({ statusCode: 500, statusMessage: error.message })
  }

  if (!member) {
    throw createError({ statusCode: 404, statusMessage: 'Submit link not found or has been reset.' })
  }

  if (!member.is_active) {
    throw createError({ statusCode: 403, statusMessage: 'Access denied. This team member is inactive.' })
  }

  const parts = await readMultipartFormData(event)
  if (!parts) {
    throw createError({ statusCode: 400, statusMessage: 'A receipt image and form fields are required.' })
  }

  const imagePart = parts.find(part =>
    (part.name === 'image' || part.name === 'file')
    && part.data.length > 0
  )

  if (!imagePart) {
    throw createError({ statusCode: 400, statusMessage: 'A receipt image is required.' })
  }

  const mimeType = imagePart.type?.toLowerCase()
  if (!mimeType || !['image/jpeg', 'image/png', 'image/webp'].includes(mimeType)) {
    throw createError({ statusCode: 415, statusMessage: 'The image must be a JPEG, PNG, or WebP file.' })
  }

  if (imagePart.data.length > 20 * 1024 * 1024) {
    throw createError({ statusCode: 413, statusMessage: 'The image exceeds the 20 MB upload limit.' })
  }

  let payload
  try {
    payload = buildReceiptSavePayload({
      merchantName: textPart(parts, 'merchant_name'),
      receiptNumber: textPart(parts, 'receipt_number'),
      transactionDate: textPart(parts, 'transaction_date'),
      transactionTime: textPart(parts, 'transaction_time'),
      totalAmount: textPart(parts, 'total_amount'),
      taxOrService: textPart(parts, 'tax_or_service'),
      currencyCode: textPart(parts, 'currency_code'),
      category: textPart(parts, 'category'),
      notes: textPart(parts, 'notes')
    })
  } catch (error) {
    if (error instanceof ReceiptValidationError) {
      throw createError({ statusCode: 400, statusMessage: error.message })
    }
    throw error
  }

  const receiptId = crypto.randomUUID()
  const extension = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg'
  const photoPath = `${member.workspace_id}/receipts/${receiptId}.${extension}`
  const { error: uploadError } = await supabase.storage
    .from('receipts')
    .upload(photoPath, imagePart.data, {
      contentType: mimeType,
      cacheControl: '3600',
      upsert: false
    })

  if (uploadError) {
    throw createError({ statusCode: 500, statusMessage: uploadError.message })
  }

  const { error: insertError } = await supabase
    .from('receipts')
    .insert({
      id: receiptId,
      workspace_id: member.workspace_id,
      member_id: null,
      submitted_by_member_id: member.id,
      ...payload,
      drive_file_url: photoPath,
      status: 'PENDING'
    })

  if (insertError) {
    await supabase.storage.from('receipts').remove([photoPath])
    throw createError({ statusCode: 500, statusMessage: insertError.message })
  }

  const monthYear = payload.transaction_date.slice(0, 7)
  await supabase.rpc('record_receipt_usage', {
    p_receipt_id: receiptId,
    p_workspace_id: member.workspace_id,
    p_month_year: monthYear
  })

  return {
    receipt: {
      id: receiptId,
      status: 'PENDING'
    }
  }
})
