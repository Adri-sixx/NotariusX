import type { serverSupabaseServiceRole } from '#supabase/server'

type Event = Parameters<typeof serverSupabaseServiceRole>[0]

export type IntelligenceReceipt = {
  id: string
  workspace_id: string
  merchant_name: string
  receipt_number: string | null
  transaction_date: string
  transaction_time: string | null
  total_amount: number | string
  tax_amount: number | string | null
  currency_code: string | null
  category: string | null
  notes: string | null
  status: string | null
  created_at: string
}

type FrequencyMetric = {
  name: string
  count: number
  total_amount: number
}

type PeriodMetric = {
  period: string
  total_amount: number
  receipt_count: number
}

export type PurchaseMetrics = {
  receipt_count: number
  total_amount: number | null
  tax_amount: number | null
  average_amount: number | null
  currency: string | null
  currency_totals: Record<string, number>
  merchant_frequency: FrequencyMetric[]
  category_frequency: FrequencyMetric[]
  status_frequency: Array<{ name: string, count: number }>
  period_comparison: {
    available: boolean
    periods: PeriodMetric[]
    latest_period: string | null
    previous_period: string | null
    change_amount: number | null
    change_percent: number | null
  }
}

function numberValue(value: number | string | null) {
  const parsed = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

function round(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

function textValue(value: unknown) {
  return String(value ?? '').trim()
}

function frequencyMetrics(
  receipts: IntelligenceReceipt[],
  field: 'merchant_name' | 'category'
) {
  const frequencies = new Map<string, { count: number, totalAmount: number }>()

  for (const receipt of receipts) {
    const rawName = field === 'merchant_name'
      ? receipt.merchant_name
      : receipt.category
    const name = textValue(rawName) || 'Uncategorized'
    const current = frequencies.get(name) ?? { count: 0, totalAmount: 0 }

    frequencies.set(name, {
      count: current.count + 1,
      totalAmount: current.totalAmount + numberValue(receipt.total_amount)
    })
  }

  return [...frequencies.entries()]
    .map(([name, value]) => ({
      name,
      count: value.count,
      total_amount: round(value.totalAmount)
    }))
    .sort((a, b) => b.count - a.count || b.total_amount - a.total_amount)
}

function periodMetrics(receipts: IntelligenceReceipt[]) {
  const periods = new Map<string, { totalAmount: number, receiptCount: number }>()

  for (const receipt of receipts) {
    const date = receipt.transaction_date?.slice(0, 7)

    if (!date || !/^\d{4}-\d{2}$/.test(date)) {
      continue
    }

    const current = periods.get(date) ?? { totalAmount: 0, receiptCount: 0 }
    periods.set(date, {
      totalAmount: current.totalAmount + numberValue(receipt.total_amount),
      receiptCount: current.receiptCount + 1
    })
  }

  const sortedPeriods = [...periods.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([period, value]) => ({
      period,
      total_amount: round(value.totalAmount),
      receipt_count: value.receiptCount
    }))

  if (sortedPeriods.length < 2) {
    return {
      available: false,
      periods: sortedPeriods,
      latest_period: sortedPeriods.at(-1)?.period ?? null,
      previous_period: null,
      change_amount: null,
      change_percent: null
    }
  }

  const latest = sortedPeriods.at(-1)!
  const previous = sortedPeriods.at(-2)!
  const changeAmount = round(latest.total_amount - previous.total_amount)
  const changePercent = previous.total_amount === 0
    ? null
    : round((changeAmount / previous.total_amount) * 100)

  return {
    available: true,
    periods: sortedPeriods,
    latest_period: latest.period,
    previous_period: previous.period,
    change_amount: changeAmount,
    change_percent: changePercent
  }
}

export function computePurchaseMetrics(receipts: IntelligenceReceipt[]): PurchaseMetrics {
  const currencyTotals = new Map<string, number>()
  const taxTotals = new Map<string, number>()

  for (const receipt of receipts) {
    const currency = textValue(receipt.currency_code).toUpperCase() || 'UNKNOWN'
    const amount = numberValue(receipt.total_amount)
    currencyTotals.set(currency, (currencyTotals.get(currency) ?? 0) + amount)
    taxTotals.set(
      currency,
      (taxTotals.get(currency) ?? 0) + numberValue(receipt.tax_amount)
    )
  }

  const currencies = [...currencyTotals.keys()]
  const hasSingleCurrency = currencies.length === 1
  const currency = hasSingleCurrency ? currencies[0]! : null
  const totalAmount = hasSingleCurrency
    ? round(currencyTotals.get(currency!) ?? 0)
    : null
  const taxAmount = hasSingleCurrency
    ? round(taxTotals.get(currency!) ?? 0)
    : null

  const statusFrequency = new Map<string, number>()
  for (const receipt of receipts) {
    const status = textValue(receipt.status).toLowerCase() || 'pending'
    statusFrequency.set(status, (statusFrequency.get(status) ?? 0) + 1)
  }

  return {
    receipt_count: receipts.length,
    total_amount: totalAmount,
    tax_amount: taxAmount,
    average_amount: totalAmount === null
      ? null
      : round(totalAmount / receipts.length),
    currency,
    currency_totals: Object.fromEntries(
      [...currencyTotals.entries()]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([code, amount]) => [code, round(amount)])
    ),
    merchant_frequency: frequencyMetrics(receipts, 'merchant_name'),
    category_frequency: frequencyMetrics(receipts, 'category'),
    status_frequency: [...statusFrequency.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count),
    period_comparison: periodMetrics(receipts)
  }
}

export function buildReceiptSummaries(receipts: IntelligenceReceipt[]) {
  return receipts.map(receipt => ({
    id: receipt.id,
    transaction_date: receipt.transaction_date,
    merchant_name: receipt.merchant_name,
    receipt_number: receipt.receipt_number,
    total_amount: numberValue(receipt.total_amount),
    tax_amount: numberValue(receipt.tax_amount),
    currency_code: textValue(receipt.currency_code).toUpperCase() || 'UNKNOWN',
    category: textValue(receipt.category) || 'Uncategorized',
    status: textValue(receipt.status).toLowerCase() || 'pending',
    notes: textValue(receipt.notes)
  }))
}

export async function generatePurchaseInsight(
  event: Event,
  prompt: string,
  metrics: PurchaseMetrics,
  receipts: IntelligenceReceipt[]
) {
  const config = useRuntimeConfig(event)
  const apiKey = config.openaiApiKey

  if (!apiKey) {
    throw new Error('OpenAI API key is not configured.')
  }

  const response = await $fetch<{
    choices?: Array<{ message?: { content?: string } }>
  }>('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: {
      model: config.openaiModel || 'gpt-4o-mini',
      temperature: 0.2,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'system',
          content: [
            'You are a purchase intelligence analyst.',
            'Use only the supplied computed_metrics and selected_receipts.',
            'Never invent or estimate numbers. If a requested comparison is unavailable, say so.',
            'Only calculate a difference or percentage comparison when the currencies are the same.',
            'Return JSON with an "insight" string containing plain natural-language text.',
            'Use one short summary paragraph followed by several simple bullet points.',
            'Do not use Markdown symbols such as #, ##, ###, *, or **.',
            'Use "- " or "• " only for bullet points.'
          ].join(' ')
        },
        {
          role: 'user',
          content: JSON.stringify({
            prompt,
            computed_metrics: metrics,
            selected_receipts: buildReceiptSummaries(receipts)
          })
        }
      ]
    }
  })

  const content = response.choices?.[0]?.message?.content

  if (!content) {
    throw new Error('OpenAI did not return purchase insight.')
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(content)
  } catch {
    throw new Error('OpenAI returned malformed purchase insight.')
  }

  if (
    !parsed
    || typeof parsed !== 'object'
    || !('insight' in parsed)
    || typeof parsed.insight !== 'string'
    || !parsed.insight.trim()
  ) {
    throw new Error('OpenAI returned invalid purchase insight.')
  }

  return parsed.insight.trim()
}
