export type ReceiptSaveForm = {
  merchantName: string
  receiptNumber: string
  transactionDate: string
  transactionTime: string
  totalAmount: string
  taxOrService: string
  currencyCode: string
  category: string
  notes: string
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

function normalizeDecimal(value: string, field: string) {
  const trimmed = value.trim()

  if (!trimmed) {
    throw new ReceiptValidationError(`${field} is required.`)
  }

  const compact = trimmed.replace(/\s/g, '')
  const commaIndex = compact.lastIndexOf(',')
  const dotIndex = compact.lastIndexOf('.')
  const separatorIndex = Math.max(commaIndex, dotIndex)
  let normalized = compact

  if (separatorIndex !== -1) {
    const integer = compact.slice(0, separatorIndex).replace(/[,.]/g, '')
    const fraction = compact.slice(separatorIndex + 1).replace(/[,.]/g, '')
    normalized = `${integer}.${fraction}`
  }

  const amount = Number(normalized)

  if (!Number.isFinite(amount) || amount < 0) {
    throw new ReceiptValidationError(`${field} must be a valid non-negative number.`)
  }

  return amount
}

function normalizeDate(value: string) {
  const trimmed = value.trim()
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

function normalizeTime(value: string) {
  const trimmed = value.trim()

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
  const merchantName = form.merchantName.trim()
  const category = form.category.trim()
  const currencyCode = form.currencyCode.trim().toUpperCase()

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
    receipt_number: form.receiptNumber.trim() || null,
    transaction_date: normalizeDate(form.transactionDate),
    transaction_time: normalizeTime(form.transactionTime),
    total_amount: normalizeDecimal(form.totalAmount, 'Total amount'),
    tax_amount: form.taxOrService.trim()
      ? normalizeDecimal(form.taxOrService, 'Tax or service')
      : 0,
    currency_code: currencyCode,
    category,
    notes: form.notes.trim() || null
  }
}
