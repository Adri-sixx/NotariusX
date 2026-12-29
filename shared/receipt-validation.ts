export type ReceiptSaveForm = {
  merchantName: unknown
  receiptNumber: unknown
  transactionDate: unknown
  transactionTime: unknown
  totalAmount: unknown
  taxOrService: unknown
  currencyCode: unknown
  category: unknown
  notes: unknown
}

export type ReceiptSavePayload = {
  merchant_name: string
  receipt_number: string | null
  transaction_date: string
  transaction_time: string | null
  total_amount: number
  tax_amount: number
  currency_code: string
  category: string
  notes: string | null
}

export class ReceiptValidationError extends Error {
  code = 'VALIDATION'

  constructor(message: string) {
    super(message)
    this.name = 'ReceiptValidationError'
  }
}

function normalizeDecimal(value: unknown, field: string, currencyCode?: string) {
  const trimmed = String(value ?? '').trim()

  if (!trimmed) {
    throw new ReceiptValidationError(`${field} is required.`)
  }

  const compact = trimmed.replace(/\s/g, '')
  let normalized = compact

  if (currencyCode?.trim().toUpperCase() === 'IDR') {
    if (compact.includes(',')) {
      const commaIndex = compact.lastIndexOf(',')
      const integer = compact.slice(0, commaIndex).replace(/[,.]/g, '')
      const fraction = compact.slice(commaIndex + 1).replace(/[,.]/g, '')
      normalized = fraction ? `${integer}.${fraction}` : integer
    } else {
      normalized = compact.replace(/\./g, '').replace(/,/g, '')
    }
  }

  if (normalized === compact && currencyCode?.trim().toUpperCase() !== 'IDR') {
    const commaIndex = compact.lastIndexOf(',')
    const dotIndex = compact.lastIndexOf('.')
    const separatorIndex = Math.max(commaIndex, dotIndex)

    if (separatorIndex !== -1) {
      const integer = compact.slice(0, separatorIndex).replace(/[,.]/g, '')
      const fraction = compact.slice(separatorIndex + 1).replace(/[,.]/g, '')
      normalized = `${integer}.${fraction}`
    }
  }

  const amount = Number(normalized)

  if (!Number.isFinite(amount) || amount < 0) {
    throw new ReceiptValidationError(`${field} must be a valid non-negative number.`)
  }

  return amount
}

function normalizeDate(value: unknown) {
  const trimmed = String(value ?? '').trim()
  const isoDate = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  const slashDate = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
  const parts = isoDate
    ? [isoDate[1], isoDate[2], isoDate[3]]
    : slashDate
      ? [slashDate[3], slashDate[2], slashDate[1]]
      : null

  if (!parts) {
    throw new ReceiptValidationError('Transaction date must use YYYY-MM-DD format.')
  }

  const [yearValue, monthValue, dayValue] = parts

  if (!yearValue || !monthValue || !dayValue) {
    throw new ReceiptValidationError('Transaction date must use YYYY-MM-DD format.')
  }

  const year = Number(yearValue)
  const month = Number(monthValue)
  const day = Number(dayValue)
  const date = new Date(Date.UTC(year, month - 1, day))

  if (
    date.getUTCFullYear() !== year
    || date.getUTCMonth() !== month - 1
    || date.getUTCDate() !== day
  ) {
    throw new ReceiptValidationError('Transaction date is not a valid calendar date.')
  }

  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function normalizeTime(value: unknown) {
  const trimmed = String(value ?? '').trim()

  if (!trimmed) {
    return null
  }

  const match = trimmed.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/)

  if (!match) {
    throw new ReceiptValidationError('Transaction time must use HH:mm format.')
  }

  const hour = Number(match[1])
  const minute = Number(match[2])

  if (hour > 23 || minute > 59) {
    throw new ReceiptValidationError('Transaction time is not valid.')
  }

  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
}

export function buildReceiptSavePayload(form: ReceiptSaveForm): ReceiptSavePayload {
  const merchantName = String(form.merchantName ?? '').trim()
  const category = String(form.category ?? '').trim()
  const currencyCode = String(form.currencyCode ?? '').trim().toUpperCase()

  if (!merchantName) {
    throw new ReceiptValidationError('Merchant name is required.')
  }

  if (!category) {
    throw new ReceiptValidationError('Category is required.')
  }

  if (!/^[A-Z]{3}$/.test(currencyCode)) {
    throw new ReceiptValidationError('Currency must be a three-letter code.')
  }

  return {
    merchant_name: merchantName,
    receipt_number: String(form.receiptNumber ?? '').trim() || null,
    transaction_date: normalizeDate(form.transactionDate),
    transaction_time: normalizeTime(form.transactionTime),
    total_amount: normalizeDecimal(form.totalAmount, 'Total amount', currencyCode),
    tax_amount: String(form.taxOrService ?? '').trim()
      ? normalizeDecimal(form.taxOrService, 'Tax or service', currencyCode)
      : 0,
    currency_code: currencyCode,
    category,
    notes: String(form.notes ?? '').trim() || null
  }
}
