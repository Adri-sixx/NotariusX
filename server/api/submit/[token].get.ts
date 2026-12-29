import { serverSupabaseServiceRole } from '#supabase/server'

type SubmitDatabase = {
  public: {
    Tables: {
      workspaces: {
        Row: { id: string, business_name: string }
        Insert: Record<string, never>
        Update: Record<string, never>
        Relationships: []
      }
      members: {
        Row: {
          id: string
          workspace_id: string
          name: string
          is_active: boolean
          submit_token: string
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
  const token = getRouterParam(event, 'token')?.trim()

  if (!token) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Submit link not found.'
    })
  }

  const supabase = serverSupabaseServiceRole<SubmitDatabase>(event)
  const { data: member, error } = await supabase
    .from('members')
    .select('id, workspace_id, name, is_active, submit_token')
    .eq('submit_token', token)
    .maybeSingle()

  if (error) {
    throw createError({
      statusCode: 500,
      statusMessage: error.message
    })
  }

  if (!member) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Submit link not found or has been reset.'
    })
  }

  if (!member.is_active) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Access denied. This team member is inactive.'
    })
  }

  const { data: workspace, error: workspaceError } = await supabase
    .from('workspaces')
    .select('id, business_name')
    .eq('id', member.workspace_id)
    .maybeSingle()

  if (workspaceError || !workspace) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Workspace not found.'
    })
  }

  return {
    member: {
      id: member.id,
      name: member.name
    },
    workspace: {
      id: workspace.id,
      business_name: workspace.business_name
    }
  }
})
