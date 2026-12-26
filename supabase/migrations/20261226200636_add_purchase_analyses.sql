CREATE TABLE IF NOT EXISTS public.purchase_analyses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL,
  prompt text NOT NULL,
  receipt_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
  computed_metrics jsonb NOT NULL DEFAULT '{}'::jsonb,
  ai_insight text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS purchase_analyses_workspace_created_idx
  ON public.purchase_analyses (workspace_id, created_at DESC);

ALTER TABLE public.purchase_analyses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view purchase analyses in owned workspaces"
  ON public.purchase_analyses;
CREATE POLICY "Users can view purchase analyses in owned workspaces"
  ON public.purchase_analyses
  FOR SELECT
  USING (
    created_by = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.workspaces
      WHERE workspaces.id = purchase_analyses.workspace_id
        AND workspaces.owner_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Users can insert purchase analyses in owned workspaces"
  ON public.purchase_analyses;
CREATE POLICY "Users can insert purchase analyses in owned workspaces"
  ON public.purchase_analyses
  FOR INSERT
  WITH CHECK (
    created_by = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.workspaces
      WHERE workspaces.id = purchase_analyses.workspace_id
        AND workspaces.owner_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Users can update purchase analyses in owned workspaces"
  ON public.purchase_analyses;
CREATE POLICY "Users can update purchase analyses in owned workspaces"
  ON public.purchase_analyses
  FOR UPDATE
  USING (
    created_by = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.workspaces
      WHERE workspaces.id = purchase_analyses.workspace_id
        AND workspaces.owner_id = auth.uid()
    )
  )
  WITH CHECK (
    created_by = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.workspaces
      WHERE workspaces.id = purchase_analyses.workspace_id
        AND workspaces.owner_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Users can delete purchase analyses in owned workspaces"
  ON public.purchase_analyses;
CREATE POLICY "Users can delete purchase analyses in owned workspaces"
  ON public.purchase_analyses
  FOR DELETE
  USING (
    created_by = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.workspaces
      WHERE workspaces.id = purchase_analyses.workspace_id
        AND workspaces.owner_id = auth.uid()
    )
  );
