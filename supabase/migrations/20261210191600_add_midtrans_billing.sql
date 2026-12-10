ALTER TABLE public.workspaces
  ADD COLUMN IF NOT EXISTS midtrans_order_id text,
  ADD COLUMN IF NOT EXISTS plan_tier text;

CREATE TABLE IF NOT EXISTS public.billing_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  midtrans_order_id text NOT NULL UNIQUE,
  plan_tier text NOT NULL CHECK (plan_tier IN ('starter', 'pro', 'business')),
  amount bigint NOT NULL CHECK (amount > 0),
  currency text NOT NULL DEFAULT 'IDR',
  status text NOT NULL DEFAULT 'pending',
  snap_token text,
  midtrans_transaction_id text,
  payment_type text,
  fraud_status text,
  settlement_time text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS billing_transactions_workspace_id_created_at_idx
  ON public.billing_transactions (workspace_id, created_at DESC);

ALTER TABLE public.billing_transactions ENABLE ROW LEVEL SECURITY;
