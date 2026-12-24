import { serverSupabaseServiceRole, serverSupabaseUser } from '#supabase/server'
import type { TeamMemberDatabase } from '../../utils/team-member-database'

type DeleteMemberBody = {
  workspace_id?: unknown
}

export default defineEventHandler(async (event) => {
  const user = await serverSupabaseUser(event)

  if (typeof user?.sub !== 'string') {
    throw createError({
      statusCode: 401,
      statusMessage: 'Sign in to delete a team member.'
    })
  }

  const memberId = getRouterParam(event, 'id')
  const body = await readBody<DeleteMemberBody | null>(event)
  const workspaceId = typeof body?.workspace_id === 'string'
    ? body.workspace_id.trim()
    : ''

  if (!memberId || !workspaceId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'A member ID and workspace_id are required.'
    })
  }

  const supabase = serverSupabaseServiceRole<TeamMemberDatabase>(event)
  const { data: workspace, error: workspaceError } = await supabase
    .from('workspaces')
    .select('id')
    .eq('id', workspaceId)
    .eq('owner_id', user.sub)
    .maybeSingle()

  if (workspaceError) {
    throw createError({
      statusCode: 500,
      statusMessage: workspaceError.message
    })
  }

  if (!workspace) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Only the workspace owner can delete team members.'
    })
  }

  const { data: member, error: deleteError } = await supabase
    .from('members')
    .delete()
    .eq('id', memberId)
    .eq('workspace_id', workspaceId)
    .select('id')
    .maybeSingle()

  if (deleteError) {
    throw createError({
      statusCode: 500,
      statusMessage: deleteError.message
    })
  }

  if (!member) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Team member not found in this workspace.'
    })
  }

  return { member }
})
