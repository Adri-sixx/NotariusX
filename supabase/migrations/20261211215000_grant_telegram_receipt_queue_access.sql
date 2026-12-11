REVOKE ALL ON TABLE public.telegram_receipt_queue FROM anon, authenticated;

GRANT SELECT, INSERT, UPDATE
  ON TABLE public.telegram_receipt_queue
  TO service_role;
