export type ReceiptScanStatus = 'idle' | 'scanning' | 'review' | 'failed'

export type ReceiptScanResult = {
  merchant: string
  receipt_number: string
  date: string
  time: string
  total_amount: number
  tax_amount: number
  currency: string
  category: string
  notes: string
  confidence: number
  receipt_url: string | null
}

export type ReceiptScanResponse = {
  receipt: ReceiptScanResult
}
