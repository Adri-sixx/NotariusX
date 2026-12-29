ALTER TABLE public.members
  ADD COLUMN IF NOT EXISTS submit_token text;

UPDATE public.members
SET submit_token = replace(gen_random_uuid()::text, '-', '')
WHERE submit_token IS NULL;

ALTER TABLE public.members
  ALTER COLUMN submit_token SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'members_submit_token_key'
      AND conrelid = 'public.members'::regclass
  ) THEN
    ALTER TABLE public.members
      ADD CONSTRAINT members_submit_token_key UNIQUE (submit_token);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS members_submit_token_idx
  ON public.members (submit_token);

ALTER TABLE public.receipts
  ADD COLUMN IF NOT EXISTS submitted_by_member_id uuid;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'receipts_submitted_by_member_id_fkey'
      AND conrelid = 'public.receipts'::regclass
  ) THEN
    ALTER TABLE public.receipts
      ADD CONSTRAINT receipts_submitted_by_member_id_fkey
      FOREIGN KEY (submitted_by_member_id)
      REFERENCES public.members(id)
      ON DELETE SET NULL;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS receipts_submitted_by_member_id_idx
  ON public.receipts (submitted_by_member_id);
