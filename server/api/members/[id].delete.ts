import { serverSupabaseServiceRole, serverSupabaseUser } from '#supabase/server'
import type { TeamMemberDatabase } from '../../utils/team-member-database'

type DeleteMemberBody = {
  workspace_id?: unknown
}

function getDatabaseStatus(error: { code?: string, status?: number, message?: string }) {
  if (error.code === '23503') {
    return {
      statusCode: 409,
      statusMessage: 'This team member is still referenced by receipt or audit data.'
    }
  }
  if (error.code === '23505') {
    return {
      statusCode: 409,
      statusMessage: 'The team member could not be deleted because another record conflicts with it.'
    }
  }
  if (error.code === 'PGRST301' || error.code === '42501') {
    return {
      statusCode: 403,
      statusMessage: 'The database denied permission to delete this team member.'
    }
  }
  return {
    statusCode: 503,
    statusMessage: 'The team member deletion service is temporarily unavailable.'
  }
}

export default defineEventHandler(async (event) => {
  let user
  try {
    user = await serverSupabaseUser(event)
  } catch {
    throw createError({
      statusCode: 503,
      statusMessage: 'Authentication service is temporarily unavailable.'
    })
  }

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
  let workspace
  let workspaceError
  try {
    const result = await supabase
      .from('workspaces')
      .select('id')
      .eq('id', workspaceId)
      .eq('owner_id', user.sub)
      .maybeSingle()
    workspace = result.data
    workspaceError = result.error
  } catch {
    workspaceError = { message: 'Database connection failed.' }
  }

  if (workspaceError) {
    throw createError(getDatabaseStatus(workspaceError))
  }

  if (!workspace) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Only the workspace owner can delete team members.'
    })
  }

  const { data: existingMember, error: memberLookupError } = await supabase
    .from('members')
    .select('id')
    .eq('id', memberId)
    .eq('workspace_id', workspaceId)
    .maybeSingle()

  if (memberLookupError) {
    throw createError(getDatabaseStatus(memberLookupError))
  }
  if (!existingMember) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Team member not found in this workspace.'
    })
  }

  // Release receipts first. Both receipt links are intentionally non-destructive:
  // deleting a submitter or assignee must not delete the submitted receipt.
  const { error: memberReceiptError } = await supabase
    .from('receipts')
    .update({ member_id: null })
    .eq('member_id', memberId)
    .eq('workspace_id', workspaceId)

  if (memberReceiptError) {
    throw createError(getDatabaseStatus(memberReceiptError))
  }

  const { error: submittedReceiptError } = await supabase
    .from('receipts')
    .update({ submitted_by_member_id: null })
    .eq('submitted_by_member_id', memberId)
    .eq('workspace_id', workspaceId)

  if (submittedReceiptError) {
    throw createError(getDatabaseStatus(submittedReceiptError))
  }

  const { data: member, error: deleteError } = await supabase
    .from('members')
    .delete()
    .eq('id', memberId)
    .eq('workspace_id', workspaceId)
    .select('id')
    .maybeSingle()

  if (deleteError) {
    throw createError(getDatabaseStatus(deleteError))
  }

  if (!member) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Team member not found in this workspace.'
    })
  }

  return { member }
})
