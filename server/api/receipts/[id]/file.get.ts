import { serverSupabaseServiceRole, serverSupabaseUser } from '#supabase/server'

type ReceiptFileDatabase = {
  public: {
    Tables: {
      workspaces: {
        Row: { id: string, owner_id: string }
        Insert: Record<string, never>
        Update: Record<string, never>
        Relationships: []
      }
      receipts: {
        Row: {
          id: string
          workspace_id: string
          drive_file_url: string | null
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

function receiptStoragePath(value: string) {
  if (!/^https?:\/\//i.test(value)) {
    return value
  }

  try {
    const url = new URL(value)
    const match = url.pathname.match(
      /\/storage\/v1\/object\/(?:public|sign|authenticated)\/receipts\/(.+)$/
    )

    return match?.[1] ? decodeURIComponent(match[1]) : ''
  } catch {
    return ''
  }
}

function isNotFoundStorageError(error: { statusCode?: string | number, message?: string }) {
  const message = error.message?.toLowerCase() ?? ''

  return error.statusCode === 404
    || error.statusCode === '404'
    || message.includes('not found')
    || message.includes('object not found')
}

export default defineEventHandler(async (event) => {
  const user = await serverSupabaseUser(event)

  if (typeof user?.sub !== 'string') {
    throw createError({
      statusCode: 401,
      statusMessage: 'Sign in to open a receipt file.'
    })
  }

  const receiptId = getRouterParam(event, 'id')

  if (!receiptId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'A receipt ID is required.'
    })
  }

  const supabase = serverSupabaseServiceRole<ReceiptFileDatabase>(event)
  const { data: receipt, error: receiptError } = await supabase
    .from('receipts')
    .select('id, workspace_id, drive_file_url')
    .eq('id', receiptId)
    .maybeSingle()

  if (receiptError) {
    throw createError({
      statusCode: 500,
      statusMessage: receiptError.message
    })
  }

  if (!receipt) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Receipt not found.'
    })
  }

  const { data: workspace, error: workspaceError } = await supabase
    .from('workspaces')
    .select('id, owner_id')
    .eq('id', receipt.workspace_id)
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
      statusMessage: 'This receipt does not belong to this account.'
    })
  }

  if (!receipt.drive_file_url) {
    throw createError({
      statusCode: 404,
      statusMessage: 'This receipt has no uploaded file.'
    })
  }

  const storagePath = receiptStoragePath(receipt.drive_file_url)

  if (!storagePath) {
    throw createError({
      statusCode: 404,
      statusMessage: 'The receipt file path is invalid.'
    })
  }

  const { data, error: storageError } = await supabase.storage
    .from('receipts')
    .createSignedUrl(storagePath, 3600)

  if (storageError) {
    throw createError({
      statusCode: isNotFoundStorageError(storageError) ? 404 : 500,
      statusMessage: isNotFoundStorageError(storageError)
        ? 'The receipt file was not found.'
        : storageError.message
    })
  }

  if (!data?.signedUrl) {
    throw createError({
      statusCode: 404,
      statusMessage: 'The receipt file was not found.'
    })
  }

  return { signedUrl: data.signedUrl }
})
