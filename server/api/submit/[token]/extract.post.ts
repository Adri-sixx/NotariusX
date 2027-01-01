import { readMultipartFormData } from 'h3'
import { serverSupabaseServiceRole } from '#supabase/server'
import { arrayBufferToBase64, extractReceiptImage } from '../../../utils/receipt-processor'
import type { ReceiptScanResponse } from '../../../../shared/receipt-scan'

type MemberDatabase = {
  public: {
    Tables: {
      members: {
        Row: { id: string, workspace_id: string, name: string, is_active: boolean, submit_token: string }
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

export default defineEventHandler(async (event) => {
  const token = getRouterParam(event, 'token')?.trim()
  const supabase = serverSupabaseServiceRole<MemberDatabase>(event)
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
  const imagePart = parts?.find(part =>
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

  const buffer = new ArrayBuffer(imagePart.data.byteLength)
  new Uint8Array(buffer).set(imagePart.data)
  const imageDataUrl = `data:${mimeType};base64,${arrayBufferToBase64(buffer)}`
  const receipt = await extractReceiptImage(event, imageDataUrl)

  const response: ReceiptScanResponse = {
    receipt: {
      merchant: receipt.merchant_name,
      receipt_number: receipt.receipt_number,
      date: receipt.transaction_date,
      time: receipt.transaction_time,
      total_amount: receipt.total_amount,
      tax_amount: receipt.tax_amount,
      currency: receipt.currency_code,
      category: receipt.category,
      notes: receipt.notes,
      confidence: receipt.confidence,
      receipt_url: null
    }
  }

  return response
})
