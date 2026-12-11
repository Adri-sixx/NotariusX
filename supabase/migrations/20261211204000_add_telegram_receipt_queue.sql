CREATE TABLE IF NOT EXISTS public.telegram_receipt_queue (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  update_id bigint NOT NULL UNIQUE,
  chat_id text NOT NULL,
  file_id text NOT NULL,
  file_unique_id text,
  caption text,
  photo_width integer,
  photo_height integer,
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'processing', 'processed', 'failed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS telegram_receipt_queue_status_created_at_idx
  ON public.telegram_receipt_queue (status, created_at);

ALTER TABLE public.telegram_receipt_queue ENABLE ROW LEVEL SECURITY;
