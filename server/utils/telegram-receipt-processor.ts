import { serverSupabaseServiceRole } from '#supabase/server'
import type { ReceiptProcessingDatabase } from './receipt-processing-database'

type Event = Parameters<typeof serverSupabaseServiceRole>[0]

type QueueRow = ReceiptProcessingDatabase['public']['Tables']['telegram_receipt_queue']['Row']

type ReceiptDetails = {
  merchant_name: string
  transaction_date: string
  total_amount: number
  tax_amount: number
  currency_code: string
  category: string
}

type TelegramFileResponse = {
  ok: boolean
  result?: {
    file_path?: string
  }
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

function getErrorDetails(error: unknown) {
  const details: Record<string, string> = {}

  if (error instanceof Error) {
    details.name = error.name
    details.message = error.message
    if (error.stack) {
      details.stack = error.stack
    }
  }

  if (isRecord(error)) {
    for (const field of ['code', 'message', 'details', 'hint']) {
      if (typeof error[field] === 'string') {
        details[field] = error[field]
      }
    }
  }

  return Object.keys(details).length > 0
    ? details
    : { message: String(error) }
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
  const transactionDate = value.transaction_date
  const totalAmount = value.total_amount
  const taxAmount = value.tax_amount
  const currencyCode = value.currency_code
  const category = value.category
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
    || typeof transactionDate !== 'string'
    || !validDate
    || typeof totalAmount !== 'number'
    || !Number.isFinite(totalAmount)
    || totalAmount < 0
    || (
      taxAmount !== null
      && (typeof taxAmount !== 'number' || !Number.isFinite(taxAmount) || taxAmount < 0)
    )
    || typeof currencyCode !== 'string'
    || !/^[A-Z]{3}$/.test(currencyCode)
    || typeof category !== 'string'
    || category.trim().length === 0
  ) {
    throw new Error('OpenAI returned receipt fields in an invalid format.')
  }

  return {
    merchant_name: merchantName.trim(),
    transaction_date: transactionDate,
    total_amount: totalAmount,
    tax_amount: taxAmount ?? 0,
    currency_code: currencyCode,
    category: category.trim()
  }
}

async function downloadTelegramPhoto(
  botToken: string,
  fileId: string
) {
  const fileResponse = await $fetch<TelegramFileResponse>(
    `https://api.telegram.org/bot${botToken}/getFile`,
    {
      query: { file_id: fileId }
    }
  )

  if (!fileResponse.ok || !fileResponse.result?.file_path) {
    throw new Error('Telegram did not return a downloadable file path.')
  }

  const response = await fetch(
    `https://api.telegram.org/file/bot${botToken}/${fileResponse.result.file_path}`
  )

  if (!response.ok) {
    throw new Error(`Telegram photo download failed with status ${response.status}.`)
  }

  const contentType = response.headers.get('content-type') ?? 'image/jpeg'
  const imageBytes = await response.arrayBuffer()

  if (imageBytes.byteLength === 0) {
    throw new Error('Telegram returned an empty photo.')
  }

  return {
    dataUrl: `data:${contentType};base64,${arrayBufferToBase64(imageBytes)}`,
    contentType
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
        content: 'Extract receipt details. Use ISO YYYY-MM-DD dates, uppercase three-letter currency codes, and a numeric tax amount or null.'
      },
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: 'Parse this receipt photo.'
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
          transaction_date: {
            type: 'string',
            pattern: '^\\d{4}-\\d{2}-\\d{2}$'
          },
          total_amount: { type: 'number' },
          tax_amount: { type: ['number', 'null'] },
          currency_code: {
            type: 'string',
            pattern: '^[A-Z]{3}$'
          },
          category: { type: 'string' }
        },
        required: [
          'merchant_name',
          'transaction_date',
          'total_amount',
          'tax_amount',
          'currency_code',
          'category'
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

async function updateUsageLog(
  supabase: ReturnType<typeof serverSupabaseServiceRole<ReceiptProcessingDatabase>>,
  workspaceId: string,
  monthYear: string
) {
  const { data: usageLog, error: usageError } = await supabase
    .from('usage_logs')
    .select('receipts_processed')
    .eq('workspace_id', workspaceId)
    .eq('month_year', monthYear)
    .maybeSingle()

  if (usageError) {
    throw usageError
  }

  const { error: upsertError } = await supabase
    .from('usage_logs')
    .upsert({
      workspace_id: workspaceId,
      month_year: monthYear,
      receipts_processed: (usageLog?.receipts_processed ?? 0) + 1
    }, {
      onConflict: 'workspace_id,month_year'
    })

  if (upsertError) {
    throw upsertError
  }
}

async function processQueueRow(
  event: Event,
  row: QueueRow
) {
  const config = useRuntimeConfig(event)
  const botToken = config.telegramBotToken

  if (!botToken) {
    throw new Error('Telegram bot token is not configured.')
  }

  const { dataUrl } = await downloadTelegramPhoto(botToken, row.file_id)
  await ingestReceiptImage(event, dataUrl, row.caption)
}

export async function ingestReceiptImage(
  event: Event,
  imageDataUrl: string,
  caption: string | null
) {
  const config = useRuntimeConfig(event)
  const apiKey = config.openaiApiKey

  if (!apiKey) {
    throw new Error('OpenAI API key is not configured.')
  }

  const details = await parseReceiptWithOpenAi(
    apiKey,
    config.openaiModel || 'gpt-4o-mini',
    imageDataUrl
  )
  const supabase = serverSupabaseServiceRole<ReceiptProcessingDatabase>(event)
  const target = await resolveTarget(supabase, caption)

  const { error: insertError } = await supabase
    .from('receipts')
    .insert({
      workspace_id: target.workspaceId,
      member_id: target.memberId,
      merchant_name: details.merchant_name,
      transaction_date: details.transaction_date,
      total_amount: details.total_amount,
      tax_amount: details.tax_amount,
      currency_code: details.currency_code,
      category: details.category,
      drive_file_url: null,
      status: 'pending'
    })

  if (insertError) {
    throw insertError
  }

  await updateUsageLog(
    supabase,
    target.workspaceId,
    details.transaction_date.slice(0, 7)
  )

  return details
}

async function markQueueRow(
  event: Event,
  rowId: string,
  status: 'processed' | 'failed'
) {
  const supabase = serverSupabaseServiceRole<ReceiptProcessingDatabase>(event)
  const { error } = await supabase
    .from('telegram_receipt_queue')
    .update({
      status,
      updated_at: new Date().toISOString()
    })
    .eq('id', rowId)

  if (error) {
    throw error
  }
}

export async function processQueuedTelegramReceipts(
  event: Event,
  limit = 10
) {
  const supabase = serverSupabaseServiceRole<ReceiptProcessingDatabase>(event)
  const { data: queuedRows, error: queueError } = await supabase
    .from('telegram_receipt_queue')
    .select('id, update_id, chat_id, file_id, file_unique_id, caption, photo_width, photo_height, status, created_at, updated_at')
    .eq('status', 'queued')
    .order('created_at', { ascending: true })
    .limit(limit)

  if (queueError) {
    throw queueError
  }

  let processed = 0
  let failed = 0

  for (const row of queuedRows ?? []) {
    const claimedAt = new Date().toISOString()
    const { data: claimedRow, error: claimError } = await supabase
      .from('telegram_receipt_queue')
      .update({
        status: 'processing',
        updated_at: claimedAt
      })
      .eq('id', row.id)
      .eq('status', 'queued')
      .select('id')
      .maybeSingle()

    if (claimError) {
      console.error(`[Telegram receipt processor] Could not claim queue row ${row.id}: ${JSON.stringify(getErrorDetails(claimError))}`)
      continue
    }
    if (!claimedRow) {
      continue
    }

    try {
      await processQueueRow(event, row)
      await markQueueRow(event, row.id, 'processed')
      processed += 1
    } catch (error) {
      failed += 1
      console.error(`[Telegram receipt processor] Queue row ${row.id} failed: ${JSON.stringify(getErrorDetails(error))}`)

      try {
        await markQueueRow(event, row.id, 'failed')
      } catch (statusError) {
        console.error(`[Telegram receipt processor] Could not mark queue row ${row.id} failed: ${JSON.stringify(getErrorDetails(statusError))}`)
      }
    }
  }

  return {
    processed,
    failed
  }
}
