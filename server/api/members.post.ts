import { serverSupabaseServiceRole, serverSupabaseUser } from '#supabase/server'
import type { TeamMemberDatabase } from '../utils/team-member-database'

type AddMemberBody = {
  workspace_id?: unknown
  name?: unknown
  phone_number?: unknown
  role?: unknown
}

export default defineEventHandler(async (event) => {
  const user = await serverSupabaseUser(event)

  if (typeof user?.sub !== 'string') {
    throw createError({
      statusCode: 401,
      statusMessage: 'Sign in to add a team member.'
    })
  }

  const body = await readBody<AddMemberBody | null>(event)
  const workspaceId = typeof body?.workspace_id === 'string'
    ? body.workspace_id.trim()
    : ''
  const name = typeof body?.name === 'string' ? body.name.trim() : ''
  const phoneNumber = typeof body?.phone_number === 'string'
    ? body.phone_number.trim()
    : ''

  if (!workspaceId || !name || !phoneNumber) {
    throw createError({
      statusCode: 400,
      statusMessage: 'A workspace_id, name, and phone_number are required.'
    })
  }

  if (body?.role !== undefined && body.role !== 'member') {
    throw createError({
      statusCode: 400,
      statusMessage: 'Only the member role is allowed.'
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
      statusMessage: 'Only the workspace owner can add team members.'
    })
  }

  const { data: member, error: insertError } = await supabase
    .from('members')
    .insert({
      workspace_id: workspaceId,
      name,
      phone_number: phoneNumber,
      role: 'member',
      is_active: true,
      submit_token: crypto.randomUUID().replaceAll('-', '')
    })
    .select('id, workspace_id, name, phone_number, role, is_active, submit_token, created_at')
    .single()

  if (insertError) {
    throw createError({
      statusCode: 500,
      statusMessage: insertError.message
    })
  }

  return { member }
})
