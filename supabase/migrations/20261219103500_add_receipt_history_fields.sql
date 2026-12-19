ALTER TABLE public.receipts
  ADD COLUMN IF NOT EXISTS receipt_number text,
  ADD COLUMN IF NOT EXISTS transaction_time text,
  ADD COLUMN IF NOT EXISTS notes text;
