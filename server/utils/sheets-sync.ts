import { getRequestURL, type H3Event } from 'h3'

type SheetsAction = 'upsert' | 'delete'

type SheetsReceipt = {
  id: string
  created_at?: string | null
  transaction_date?: string | null
  transaction_time?: string | null
  merchant_name?: string | null
  receipt_number?: string | null
  currency_code?: string | null
  total_amount?: number | string | null
  tax_amount?: number | string | null
  tax_or_service?: number | string | null
  category?: string | null
  notes?: string | null
  status?: string | null
}

type CloudflareEventContext = {
  cloudflare?: {
    env?: Record<string, unknown>
    context?: {
      waitUntil?: (promise: Promise<unknown>) => void
    }
  }
}

function readString(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : ''
}

function getCloudflareContext(event: H3Event) {
  return (event.context as CloudflareEventContext).cloudflare
}

function formatWib(value: string | null | undefined) {
  const date = value ? new Date(value) : new Date()

  if (Number.isNaN(date.getTime())) {
    return ''
  }

  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(date)
  const getPart = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find(part => part.type === type)?.value
  const year = getPart('year')
  const month = getPart('month')
  const day = getPart('day')
  const hour = getPart('hour')
  const minute = getPart('minute')
  const second = getPart('second')

  return year && month && day && hour && minute && second
    ? `${year}-${month}-${day} ${hour}:${minute}:${second} WIB`
    : ''
}

function buildAppReceiptUrl(event: H3Event, receiptId: string) {
  const configuredBaseUrl = readString(
    getCloudflareContext(event)?.env?.APP_BASE_URL
  )
  const requestOrigin = getRequestURL(event).origin

  try {
    const url = new URL('/history', configuredBaseUrl || requestOrigin)
    url.searchParams.set('receipt', receiptId)
    return url.toString()
  } catch {
    const url = new URL('/history', requestOrigin)
    url.searchParams.set('receipt', receiptId)
    return url.toString()
  }
}

function buildSheetsReceipt(event: H3Event, receipt: SheetsReceipt) {
  const now = new Date().toISOString()

  return {
    receipt_id: receipt.id,
    created_at_wib: formatWib(receipt.created_at),
    transaction_date: receipt.transaction_date ?? '',
    transaction_time: receipt.transaction_time ?? '',
    merchant_name: receipt.merchant_name ?? '',
    receipt_number: receipt.receipt_number ?? '',
    currency_code: receipt.currency_code ?? '',
    total_amount: receipt.total_amount ?? 0,
    tax_amount: receipt.tax_amount ?? receipt.tax_or_service ?? 0,
    category: receipt.category ?? '',
    notes: receipt.notes ?? '',
    app_receipt_url: buildAppReceiptUrl(event, receipt.id),
    status: receipt.status ?? '',
    updated_at_wib: formatWib(now)
  }
}

export async function syncReceiptToSheets(
  event: H3Event,
  action: SheetsAction,
  receipt: SheetsReceipt
) {
  const cloudflare = getCloudflareContext(event)
  const config = useRuntimeConfig(event)
  const url = readString(cloudflare?.env?.SHEETS_WEBHOOK_URL)
    || readString(config.sheetsWebhookUrl)
  const token = readString(cloudflare?.env?.SHEETS_WEBHOOK_TOKEN)
    || readString(config.sheetsWebhookToken)

  if (!url || !token) {
    console.error('Google Sheets sync is not configured.', {
      action,
      receiptId: receipt.id
    })
    return false
  }

  try {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 7000)
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json'
        },
        body: JSON.stringify({
          token,
          action,
          receipt: buildSheetsReceipt(event, receipt)
        }),
        signal: controller.signal
      })

      if (!response.ok) {
        throw new Error(`Google Sheets webhook returned ${response.status}.`)
      }
      return true
    } finally {
      clearTimeout(timeout)
    }
  } catch (error) {
    console.error('Google Sheets sync failed.', {
      action,
      receiptId: receipt.id,
      error: error instanceof Error ? error.message : String(error)
    })
    return false
  }
}

export function queueReceiptSheetsSync(
  event: H3Event,
  action: SheetsAction,
  receipt: SheetsReceipt
) {
  const promise = syncReceiptToSheets(event, action, receipt)
  const waitUntil = getCloudflareContext(event)?.context?.waitUntil

  if (waitUntil) {
    waitUntil(promise)
  } else {
    void promise
  }
}
