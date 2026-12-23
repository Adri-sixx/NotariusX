ALTER TABLE public.receipts
  ADD COLUMN IF NOT EXISTS usage_counted boolean NOT NULL DEFAULT false;

UPDATE public.receipts
SET usage_counted = true
WHERE usage_counted = false;

CREATE OR REPLACE FUNCTION public.record_receipt_usage(
  p_receipt_id uuid,
  p_workspace_id uuid,
  p_month_year text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_usage_counted boolean;
BEGIN
  IF auth.uid() IS NOT NULL
    AND NOT EXISTS (
      SELECT 1
      FROM public.workspaces
      WHERE id = p_workspace_id
        AND owner_id = auth.uid()
    )
  THEN
    RAISE EXCEPTION 'Workspace does not belong to this account.';
  END IF;

  SELECT usage_counted
  INTO v_usage_counted
  FROM public.receipts
  WHERE id = p_receipt_id
    AND workspace_id = p_workspace_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Receipt not found in this workspace.';
  END IF;

  IF v_usage_counted THEN
    RETURN false;
  END IF;

  INSERT INTO public.usage_logs (
    workspace_id,
    month_year,
    receipts_processed
  )
  VALUES (
    p_workspace_id,
    p_month_year,
    1
  )
  ON CONFLICT (workspace_id, month_year)
  DO UPDATE
  SET receipts_processed = public.usage_logs.receipts_processed + 1;

  UPDATE public.receipts
  SET usage_counted = true
  WHERE id = p_receipt_id
    AND workspace_id = p_workspace_id;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.record_receipt_usage(uuid, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_receipt_usage(uuid, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_receipt_usage(uuid, uuid, text) TO service_role;
