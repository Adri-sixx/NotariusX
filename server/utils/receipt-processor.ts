import { serverSupabaseServiceRole } from '#supabase/server'
import type { ReceiptProcessingDatabase } from './receipt-processing-database'

type Event = Parameters<typeof serverSupabaseServiceRole>[0]

type ReceiptDetails = {
  merchant_name: string
  receipt_number: string
  transaction_date: string
  transaction_time: string
  total_amount: number
  tax_amount: number
  currency_code: string
  tax_or_service: number
  category: string
  notes: string
  confidence: number
}

type OpenAiResponse = {
  choices?: Array<{
    message?: {
      content?: string | null
    }
  }>
}

type OpenAiResponseFormat
  = | {
    type: 'json_schema'
    json_schema: {
      name: 'receipt_details'
      strict: true
      schema: Record<string, unknown>
    }
  }
  | {
    type: 'json_object'
  }

type CaptionHints = {
  workspace: string | null
  member: string | null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function getOpenAiErrorDetails(error: unknown) {
  const errorRecord = isRecord(error) ? error : null
  const response = errorRecord && isRecord(errorRecord.response)
    ? errorRecord.response
    : null
  const status = typeof errorRecord?.status === 'number'
    ? errorRecord.status
    : typeof errorRecord?.statusCode === 'number'
      ? errorRecord.statusCode
      : typeof response?.status === 'number'
        ? response.status
        : undefined
  const data = errorRecord?.data ?? response?._data
  const message = error instanceof Error
    ? error.message
    : typeof errorRecord?.message === 'string'
      ? errorRecord.message
      : typeof data === 'string'
        ? data
        : undefined

  return { status, data, message }
}

function logOpenAiError(model: string, error: unknown) {
  const { status, data, message } = getOpenAiErrorDetails(error)

  console.error('OpenAI chat completion failed.', {
    model,
    status,
    data,
    message
  })
}

function isJsonSchemaRejection(error: unknown) {
  const { status, data, message } = getOpenAiErrorDetails(error)
  const details = `${message ?? ''} ${JSON.stringify(data ?? '')}`

  return status === 400
    && /response_format|json_schema|schema|strict/i.test(details)
}

function supportsTemperature(model: string) {
  return !/^(?:gpt-5(?:[-.]|$)|o[134](?:-|$))/i.test(model)
}

function validateImageDataUrl(imageDataUrl: string) {
  const match = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i.exec(imageDataUrl)
  const base64Data = match?.[2]

  if (!base64Data) {
    throw new Error('Invalid image data URL.')
  }

  const validBase64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/
    .test(base64Data)

  if (!validBase64 || base64Data.length === 0) {
    throw new Error('Invalid or truncated image data URL.')
  }
}

function normalizeHint(value: string) {
  return value.trim().toLowerCase()
}

function normalizeExtractedAmount(value: unknown, currencyCode: unknown) {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 ? value : null
  }

  if (typeof value !== 'string') {
    return null
  }

  const compact = value.trim().replace(/\s/g, '')
  if (!compact) {
    return null
  }

  let normalized = compact
  if (String(currencyCode ?? '').trim().toUpperCase() === 'IDR') {
    normalized = compact.includes(',')
      ? compact.replace(/\./g, '').replace(',', '.')
      : compact.replace(/\./g, '').replace(/,/g, '')
  } else {
    const commaIndex = compact.lastIndexOf(',')
    const dotIndex = compact.lastIndexOf('.')
    const separatorIndex = Math.max(commaIndex, dotIndex)
    if (separatorIndex !== -1) {
      normalized = `${compact.slice(0, separatorIndex).replace(/[,.]/g, '')}.${compact.slice(separatorIndex + 1).replace(/[,.]/g, '')}`
    }
  }

  const amount = Number(normalized)
  return Number.isFinite(amount) && amount >= 0 ? amount : null
}

export function arrayBufferToBase64(buffer: ArrayBuffer) {
  let binary = ''
  const bytes = new Uint8Array(buffer)

  for (let index = 0; index < bytes.byteLength; index += 1) {
    binary += String.fromCharCode(bytes[index] ?? 0)
  }

  return btoa(binary)
}

function extractCaptionHints(caption: string | null): CaptionHints {
  const hints: CaptionHints = {
    workspace: null,
    member: null
  }

  if (!caption) {
    return hints
  }

  const workspaceMatch = caption.match(/^\s*workspace\s*:\s*(.+?)\s*$/im)
  const memberMatch = caption.match(/^\s*(?:member|sender)\s*:\s*(.+?)\s*$/im)

  if (workspaceMatch?.[1]) {
    hints.workspace = workspaceMatch[1].trim()
  }
  if (memberMatch?.[1]) {
    hints.member = memberMatch[1].trim()
  }

  return hints
}

function parseReceiptDetails(value: unknown): ReceiptDetails {
  if (!isRecord(value)) {
    throw new Error('OpenAI returned an invalid receipt response.')
  }

  const merchantName = value.merchant_name
  const receiptNumber = value.receipt_number
  const transactionDate = value.transaction_date
  const transactionTime = value.transaction_time
  const totalAmount = value.total_amount
  const taxAmount = value.tax_amount
  const currencyCode = value.currency_code
  const taxOrService = value.tax_or_service
  const category = value.category
  const notes = value.notes
  const confidenceValue = value.confidence
  const normalizedCurrencyCode = typeof currencyCode === 'string'
    ? currencyCode.trim().toUpperCase()
    : ''
  const normalizedTotalAmount = normalizeExtractedAmount(totalAmount, normalizedCurrencyCode)
  const normalizedTaxAmount = taxAmount === null
    ? null
    : normalizeExtractedAmount(taxAmount, normalizedCurrencyCode)
  const normalizedTaxOrService = normalizeExtractedAmount(taxOrService, normalizedCurrencyCode)
  const dateParts = typeof transactionDate === 'string'
    ? transactionDate.match(/^(\d{4})-(\d{2})-(\d{2})$/)
    : null
  const date = dateParts
    ? new Date(Date.UTC(
        Number(dateParts[1]),
        Number(dateParts[2]) - 1,
        Number(dateParts[3])
      ))
    : null
  const validDate = date
    && date.getUTCFullYear() === Number(dateParts?.[1])
    && date.getUTCMonth() === Number(dateParts?.[2]) - 1
    && date.getUTCDate() === Number(dateParts?.[3])

  if (
    typeof merchantName !== 'string'
    || merchantName.trim().length === 0
    || (receiptNumber !== null && typeof receiptNumber !== 'string')
    || typeof transactionDate !== 'string'
    || !validDate
    || (
      transactionTime !== null
      && (
        typeof transactionTime !== 'string'
        || !/^([01]\d|2[0-3]):[0-5]\d$/.test(transactionTime)
      )
    )
    || normalizedTotalAmount === null
    || (taxAmount !== null && normalizedTaxAmount === null)
    || typeof currencyCode !== 'string'
    || !/^[A-Z]{3}$/.test(normalizedCurrencyCode)
    || normalizedTaxOrService === null
    || typeof category !== 'string'
    || category.trim().length === 0
    || typeof notes !== 'string'
    || (
      confidenceValue !== undefined
      && (
        typeof confidenceValue !== 'number'
        || !Number.isFinite(confidenceValue)
        || confidenceValue < 0
        || confidenceValue > 1
      )
    )
  ) {
    throw new Error('OpenAI returned receipt fields in an invalid format.')
  }

  return {
    merchant_name: merchantName.trim(),
    receipt_number: receiptNumber === null ? '' : receiptNumber.trim(),
    transaction_date: transactionDate,
    transaction_time: typeof transactionTime === 'string' ? transactionTime : '',
    total_amount: normalizedTotalAmount,
    tax_amount: normalizedTaxAmount ?? 0,
    currency_code: normalizedCurrencyCode,
    tax_or_service: normalizedTaxOrService,
    category: category.trim(),
    notes: notes.trim(),
    confidence: typeof confidenceValue === 'number' ? confidenceValue : 0.75
  }
}

export async function parseReceiptWithOpenAi(
  apiKey: string,
  model: string,
  imageDataUrl: string
) {
  validateImageDataUrl(imageDataUrl)

  const createRequestBody = (responseFormat: OpenAiResponseFormat) => ({
    model,
    ...(supportsTemperature(model) ? { temperature: 0 } : {}),
    response_format: responseFormat,
    messages: [
      {
        role: 'system',
        content: 'Extract receipt details. Use ISO YYYY-MM-DD dates, HH:MM transaction_time or null, and uppercase three-letter currency codes. Return numeric amounts, not strings. For IDR, dots are thousands separators, not decimal separators: 14.900 means integer 14900, never 14.9. If an amount contains a comma, treat it as a decimal separator for IDR. Return receipt_number as an empty string or null when no receipt/check/order number is printed. Put a concise plain-text item/value summary in notes. Do not confuse the transaction total with an empty tip or blank handwritten total line. When a restaurant receipt has a line such as "TOTAL: $_____" with no handwritten amount, use the already printed total amount immediately above or below that line (for example 42.07). Return tax_amount and tax_or_service as non-negative numbers or null/0 as appropriate.'
      },
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: 'Parse this receipt photo. Extract the printed receipt/check number when present, otherwise return null or an empty string. Extract a valid printed transaction time as HH:MM or null. Return notes as a concise plain-text summary of important printed items and values on the receipt. For restaurant totals, if the handwritten "TOTAL: $_____" line is blank, use the printed total amount, not zero. Return confidence from 0 to 1.'
          },
          {
            type: 'image_url',
            image_url: {
              url: imageDataUrl
            }
          }
        ]
      }
    ]
  })
  const schemaResponseFormat: OpenAiResponseFormat = {
    type: 'json_schema',
    json_schema: {
      name: 'receipt_details',
      strict: true,
      schema: {
        type: 'object',
        properties: {
          merchant_name: { type: 'string' },
          receipt_number: { type: ['string', 'null'] },
          transaction_date: {
            type: 'string',
            pattern: '^\\d{4}-\\d{2}-\\d{2}$'
          },
          transaction_time: {
            type: ['string', 'null']
          },
          total_amount: { type: 'number' },
          tax_amount: { type: ['number', 'null'] },
          currency_code: {
            type: 'string',
            pattern: '^[A-Z]{3}$'
          },
          tax_or_service: { type: 'number' },
          category: { type: 'string' },
          notes: { type: 'string' },
          confidence: { type: 'number', minimum: 0, maximum: 1 }
        },
        required: [
          'merchant_name',
          'receipt_number',
          'transaction_date',
          'transaction_time',
          'total_amount',
          'tax_amount',
          'currency_code',
          'tax_or_service',
          'category',
          'notes',
          'confidence'
        ],
        additionalProperties: false
      }
    }
  }
  const requestOptions = (body: ReturnType<typeof createRequestBody>) => ({
    method: 'POST' as const,
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body
  })
  let response: OpenAiResponse

  try {
    response = await $fetch<OpenAiResponse>(
      'https://api.openai.com/v1/chat/completions',
      requestOptions(createRequestBody(schemaResponseFormat))
    )
  } catch (error) {
    logOpenAiError(model, error)

    if (!isJsonSchemaRejection(error)) {
      throw error
    }

    try {
      response = await $fetch<OpenAiResponse>(
        'https://api.openai.com/v1/chat/completions',
        requestOptions(createRequestBody({ type: 'json_object' }))
      )
    } catch (fallbackError) {
      logOpenAiError(model, fallbackError)
      throw fallbackError
    }
  }

  const content = response.choices?.[0]?.message?.content

  if (!content) {
    throw new Error('OpenAI did not return receipt details.')
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(content)
  } catch {
    throw new Error('OpenAI returned malformed JSON.')
  }

  return parseReceiptDetails(parsed)
}

async function resolveTarget(
  supabase: ReturnType<typeof serverSupabaseServiceRole<ReceiptProcessingDatabase>>,
  caption: string | null
) {
  const hints = extractCaptionHints(caption)
  const { data: workspaces, error: workspaceError } = await supabase
    .from('workspaces')
    .select('id, business_name')

  if (workspaceError) {
    throw workspaceError
  }

  const normalizedWorkspaceHint = hints.workspace
    ? normalizeHint(hints.workspace)
    : null
  const workspaceMatches = normalizedWorkspaceHint
    ? (workspaces ?? []).filter(workspace =>
        normalizeHint(workspace.business_name) === normalizedWorkspaceHint
      )
    : workspaces ?? []

  if (normalizedWorkspaceHint && workspaceMatches.length !== 1) {
    throw new Error(
      workspaceMatches.length === 0
        ? `No workspace matched caption hint "${hints.workspace}".`
        : `Multiple workspaces matched caption hint "${hints.workspace}".`
    )
  }

  if (!normalizedWorkspaceHint && !hints.member && workspaceMatches.length !== 1) {
    throw new Error(
      workspaceMatches.length === 0
        ? 'No workspace is available for this receipt.'
        : 'Receipt has no workspace or member hint and multiple workspaces are available.'
    )
  }

  let workspaceId = workspaceMatches.length === 1
    ? workspaceMatches[0]?.id
    : undefined

  if (!hints.member) {
    if (!workspaceId) {
      throw new Error('Could not resolve a target workspace.')
    }

    return { workspaceId, memberId: null }
  }

  const { data: members, error: memberError } = await supabase
    .from('members')
    .select('id, workspace_id, name, phone_number')

  if (memberError) {
    throw memberError
  }

  const normalizedMemberHint = normalizeHint(hints.member)
  const memberMatches = (members ?? []).filter(member =>
    (
      normalizeHint(member.name) === normalizedMemberHint
      || (
        member.phone_number
        && normalizeHint(member.phone_number) === normalizedMemberHint
      )
    )
    && (!workspaceId || member.workspace_id === workspaceId)
  )

  if (memberMatches.length !== 1) {
    throw new Error(
      memberMatches.length === 0
        ? `No member matched caption hint "${hints.member}".`
        : `Multiple members matched caption hint "${hints.member}".`
    )
  }

  const member = memberMatches[0]
  workspaceId = member?.workspace_id

  if (!workspaceId || !member?.id) {
    throw new Error('Could not resolve a target workspace and member.')
  }

  return {
    workspaceId,
    memberId: member.id
  }
}

async function recordReceiptUsage(
  supabase: ReturnType<typeof serverSupabaseServiceRole<ReceiptProcessingDatabase>>,
  receiptId: string,
  workspaceId: string,
  monthYear: string
) {
  const { error } = await supabase.rpc(
    'record_receipt_usage',
    {
      p_receipt_id: receiptId,
      p_workspace_id: workspaceId,
      p_month_year: monthYear
    }
  )

  if (error) {
    throw error
  }
}

export async function extractReceiptImage(
  event: Event,
  imageDataUrl: string
) {
  const config = useRuntimeConfig(event)
  const apiKey = config.openaiApiKey

  if (!apiKey) {
    throw new Error('OpenAI API key is not configured.')
  }

  return await parseReceiptWithOpenAi(
    apiKey,
    config.openaiModel || 'gpt-4o-mini',
    imageDataUrl
  )
}

export async function ingestReceiptImage(
  event: Event,
  imageDataUrl: string,
  caption: string | null,
  requestedReceiptId?: string
) {
  const details = await extractReceiptImage(event, imageDataUrl)
  const supabase = serverSupabaseServiceRole<ReceiptProcessingDatabase>(event)
  const target = await resolveTarget(supabase, caption)
  const receiptId = requestedReceiptId || crypto.randomUUID()

  const { error: insertError } = await supabase
    .from('receipts')
    .insert({
      id: receiptId,
      workspace_id: target.workspaceId,
      member_id: target.memberId,
      merchant_name: details.merchant_name,
      receipt_number: details.receipt_number || null,
      transaction_date: details.transaction_date,
      transaction_time: details.transaction_time || null,
      total_amount: details.total_amount,
      tax_amount: details.tax_or_service,
      currency_code: details.currency_code,
      category: details.category,
      notes: details.notes || null,
      drive_file_url: null,
      status: 'pending'
    })

  if (insertError && insertError.code !== '23505') {
    throw insertError
  }

  if (insertError) {
    const { data: existingReceipt, error: lookupError } = await supabase
      .from('receipts')
      .select('id')
      .eq('id', receiptId)
      .eq('workspace_id', target.workspaceId)
      .maybeSingle()

    if (lookupError) {
      throw lookupError
    }

    if (!existingReceipt) {
      throw insertError
    }
  }

  await recordReceiptUsage(
    supabase,
    receiptId,
    target.workspaceId,
    details.transaction_date.slice(0, 7)
  )

  return details
}
