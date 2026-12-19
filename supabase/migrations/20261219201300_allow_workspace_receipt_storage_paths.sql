INSERT INTO storage.buckets (id, name, public)
VALUES ('receipts', 'receipts', false)
ON CONFLICT (id) DO UPDATE SET public = false;

DROP POLICY IF EXISTS "Authenticated users can upload receipt photos" ON storage.objects;
CREATE POLICY "Authenticated users can upload receipt photos"
ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'receipts'
  AND EXISTS (
    SELECT 1
    FROM public.workspaces
    WHERE workspaces.id::text = (storage.foldername(name))[1]
      AND workspaces.owner_id = auth.uid()
  )
);

DROP POLICY IF EXISTS "Authenticated users can view receipt photos" ON storage.objects;
CREATE POLICY "Authenticated users can view receipt photos"
ON storage.objects
FOR SELECT
TO authenticated
USING (
  bucket_id = 'receipts'
  AND EXISTS (
    SELECT 1
    FROM public.workspaces
    WHERE workspaces.id::text = (storage.foldername(name))[1]
      AND workspaces.owner_id = auth.uid()
  )
);

DROP POLICY IF EXISTS "Authenticated users can delete receipt photos" ON storage.objects;
CREATE POLICY "Authenticated users can delete receipt photos"
ON storage.objects
FOR DELETE
TO authenticated
USING (
  bucket_id = 'receipts'
  AND EXISTS (
    SELECT 1
    FROM public.workspaces
    WHERE workspaces.id::text = (storage.foldername(name))[1]
      AND workspaces.owner_id = auth.uid()
  )
);
