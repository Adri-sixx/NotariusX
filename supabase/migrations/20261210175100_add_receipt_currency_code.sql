ALTER TABLE public.receipts
  ADD COLUMN IF NOT EXISTS currency_code text;

UPDATE public.receipts
SET currency_code = 'IDR'
WHERE currency_code IS NULL;

ALTER TABLE public.receipts
  ALTER COLUMN currency_code SET DEFAULT 'USD',
  ALTER COLUMN currency_code SET NOT NULL;
