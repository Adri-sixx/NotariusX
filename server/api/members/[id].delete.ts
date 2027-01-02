import { serverSupabaseServiceRole, serverSupabaseUser } from '#supabase/server'
import type { TeamMemberDatabase } from '../../utils/team-member-database'

type DeleteMemberBody = {
  workspace_id?: unknown
}

const DELETE_STEP_TIMEOUT_MS = 7000

async function withDeleteTimeout<T>(
  label: string,
  operation: (signal: AbortSignal) => PromiseLike<T> | T,
  timeoutMs = DELETE_STEP_TIMEOUT_MS
) {
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined

  try {
    return await Promise.race([
      Promise.resolve(operation(controller.signal)),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort()
          reject(new Error(`Delete member timeout: ${label}`))
        }, timeoutMs)
      })
    ])
  } finally {
    if (timer) {
      clearTimeout(timer)
    }
  }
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
  console.log('[delete-member] start')
  let user
  try {
    console.log('[delete-member] auth check')
    user = await withDeleteTimeout('auth check', () => serverSupabaseUser(event), 5000)
  } catch (error) {
    console.error('[delete-member] auth failed', {
      error: error instanceof Error ? error.message : String(error)
    })
    throw createError({
      statusCode: 503,
      statusMessage: 'Authentication service is temporarily unavailable.'
    })
  }

  if (typeof user?.sub !== 'string') {
    console.warn('[delete-member] auth missing user')
    throw createError({
      statusCode: 401,
      statusMessage: 'Sign in to delete a team member.'
    })
  }

  const memberId = getRouterParam(event, 'id')
  console.log('[delete-member] read request body')
  let body: DeleteMemberBody | null
  try {
    body = await withDeleteTimeout(
      'read request body',
      () => readBody<DeleteMemberBody | null>(event),
      3000
    )
  } catch (error) {
    console.error('[delete-member] request body timeout', {
      error: error instanceof Error ? error.message : String(error)
    })
    throw createError({
      statusCode: 400,
      statusMessage: 'The delete request body could not be read.'
    })
  }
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
    console.log('[delete-member] query workspace')
    const result = await withDeleteTimeout('workspace ownership query', signal =>
      supabase
        .from('workspaces')
        .select('id')
        .eq('id', workspaceId)
        .eq('owner_id', user.sub)
        .abortSignal(signal)
        .maybeSingle()
    )
    workspace = result.data
    workspaceError = result.error
  } catch (error) {
    console.error('[delete-member] workspace query failed', {
      error: error instanceof Error ? error.message : String(error)
    })
    workspaceError = { message: 'Database connection timed out.' }
  }

  if (workspaceError) {
    throw createError(getDatabaseStatus(workspaceError))
  }

  if (!workspace) {
    console.warn('[delete-member] workspace ownership not found')
    throw createError({
      statusCode: 403,
      statusMessage: 'Only the workspace owner can delete team members.'
    })
  }

  console.log('[delete-member] query member')
  let existingMember
  let memberLookupError
  try {
    const result = await withDeleteTimeout('member lookup', signal =>
      supabase
        .from('members')
        .select('id')
        .eq('id', memberId)
        .eq('workspace_id', workspaceId)
        .abortSignal(signal)
        .maybeSingle()
    )
    existingMember = result.data
    memberLookupError = result.error
  } catch (error) {
    console.error('[delete-member] member lookup timeout', {
      error: error instanceof Error ? error.message : String(error)
    })
    throw createError({ statusCode: 504, statusMessage: 'Member lookup timed out.' })
  }

  if (memberLookupError) {
    throw createError(getDatabaseStatus(memberLookupError))
  }
  if (!existingMember) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Team member not found in this workspace.'
    })
  }

  // The submitted_by_member_id foreign key uses ON DELETE SET NULL. This
  // explicitly nulls the link too for deployments that are missing that FK.
  console.log('[delete-member] cleanup receipt links')
  let submittedReceiptError
  try {
    const result = await withDeleteTimeout('receipt link cleanup', signal =>
      supabase
        .from('receipts')
        .update({ submitted_by_member_id: null })
        .eq('submitted_by_member_id', memberId)
        .eq('workspace_id', workspaceId)
        .abortSignal(signal)
    )
    submittedReceiptError = result.error
  } catch (error) {
    console.error('[delete-member] receipt link cleanup timeout', {
      error: error instanceof Error ? error.message : String(error)
    })
    throw createError({ statusCode: 504, statusMessage: 'Receipt link cleanup timed out.' })
  }

  if (
    submittedReceiptError
    && submittedReceiptError.code !== 'PGRST204'
    && !/submitted_by_member_id|column .* does not exist/i.test(submittedReceiptError.message || '')
  ) {
    throw createError(getDatabaseStatus(submittedReceiptError))
  }

  console.log('[delete-member] delete row')
  let member
  let deleteError
  try {
    const result = await withDeleteTimeout('member delete', signal =>
      supabase
        .from('members')
        .delete()
        .eq('id', memberId)
        .eq('workspace_id', workspaceId)
        .select('id')
        .abortSignal(signal)
        .maybeSingle()
    )
    member = result.data
    deleteError = result.error
  } catch (error) {
    console.error('[delete-member] delete row timeout', {
      error: error instanceof Error ? error.message : String(error)
    })
    throw createError({ statusCode: 504, statusMessage: 'Member delete timed out.' })
  }

  if (deleteError) {
    throw createError(getDatabaseStatus(deleteError))
  }

  if (!member) {
    console.warn('[delete-member] deleted row missing')
    throw createError({
      statusCode: 404,
      statusMessage: 'Team member not found in this workspace.'
    })
  }

  console.log('[delete-member] complete')
  return { member }
})
