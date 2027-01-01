export type ReceiptScanStatus = 'idle' | 'scanning' | 'review' | 'failed'

export type ReceiptScanResult = {
  merchant: string
  date: string
  total_amount: number
  tax_amount: number
  currency: string
  category: string
  confidence: number
  receipt_url: string | null
}

export type ReceiptScanResponse = {
  receipt: ReceiptScanResult
}
