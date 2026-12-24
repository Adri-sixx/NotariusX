import { serverSupabaseServiceRole, serverSupabaseUser } from '#supabase/server'
import type { TeamMemberDatabase } from '../../utils/team-member-database'

type UpdateMemberBody = {
  workspace_id?: unknown
  is_active?: unknown
}

export default defineEventHandler(async (event) => {
  const user = await serverSupabaseUser(event)

  if (typeof user?.sub !== 'string') {
    throw createError({
      statusCode: 401,
      statusMessage: 'Sign in to update a team member.'
    })
  }

  const memberId = getRouterParam(event, 'id')
  const body = await readBody<UpdateMemberBody | null>(event)
  const workspaceId = typeof body?.workspace_id === 'string'
    ? body.workspace_id.trim()
    : ''

  if (!memberId || !workspaceId || typeof body?.is_active !== 'boolean') {
    throw createError({
      statusCode: 400,
      statusMessage: 'A member ID, workspace_id, and is_active are required.'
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
      statusMessage: 'Only the workspace owner can update team members.'
    })
  }

  const { data: member, error: updateError } = await supabase
    .from('members')
    .update({ is_active: body.is_active })
    .eq('id', memberId)
    .eq('workspace_id', workspaceId)
    .select('id')
    .maybeSingle()

  if (updateError) {
    throw createError({
      statusCode: 500,
      statusMessage: updateError.message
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
