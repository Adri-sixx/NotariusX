import { serverSupabaseServiceRole, serverSupabaseUser } from '#supabase/server'

type IntelligenceDatabase = {
  public: {
    Tables: {
      workspaces: {
        Row: { id: string, owner_id: string }
        Insert: Record<string, never>
        Update: Record<string, never>
        Relationships: []
      }
      purchase_analyses: {
        Row: {
          id: string
          workspace_id: string
          created_by: string
          title: string
          prompt: string
          receipt_ids: string[]
          computed_metrics: Record<string, unknown>
          ai_insight: string
          created_at: string
        }
        Insert: Record<string, never>
        Update: Record<string, never>
        Relationships: []
      }
    }
    Views: Record<string, never>
    Functions: Record<string, never>
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}

export default defineEventHandler(async (event) => {
  const user = await serverSupabaseUser(event)

  if (typeof user?.sub !== 'string') {
    throw createError({
      statusCode: 401,
      statusMessage: 'Sign in to view purchase analysis history.'
    })
  }

  const query = getQuery(event)
  const workspaceId = typeof query.workspace_id === 'string'
    ? query.workspace_id.trim()
    : ''

  if (!workspaceId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'A workspace_id is required.'
    })
  }

  const supabase = serverSupabaseServiceRole<IntelligenceDatabase>(event)
  const { data: workspace, error: workspaceError } = await supabase
    .from('workspaces')
    .select('id, owner_id')
    .eq('id', workspaceId)
    .eq('owner_id', user.sub)
    .maybeSingle()

  if (workspaceError) {
    throw createError({ statusCode: 500, statusMessage: workspaceError.message })
  }

  if (!workspace) {
    throw createError({
      statusCode: 403,
      statusMessage: 'The workspace_id does not belong to this account.'
    })
  }

  const { data: analyses, error } = await supabase
    .from('purchase_analyses')
    .select('*')
    .eq('workspace_id', workspaceId)
    .eq('created_by', user.sub)
    .order('created_at', { ascending: false })

  if (error) {
    throw createError({ statusCode: 500, statusMessage: error.message })
  }

  return { analyses: analyses ?? [] }
})
