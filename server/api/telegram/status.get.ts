import { serverSupabaseUser } from '#supabase/server'

type TelegramGetMeResponse = {
  ok: boolean
  result?: {
    username?: string
  }
}

export default defineEventHandler(async (event) => {
  const user = await serverSupabaseUser(event)

  if (!user) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Sign in to check the Telegram bot status.'
    })
  }

  const { telegramBotToken } = useRuntimeConfig(event)

  if (!telegramBotToken) {
    throw createError({
      statusCode: 503,
      statusMessage: 'The Telegram bot is not configured.'
    })
  }

  let response: TelegramGetMeResponse

  try {
    response = await $fetch<TelegramGetMeResponse>(
      `https://api.telegram.org/bot${telegramBotToken}/getMe`
    )
  } catch {
    throw createError({
      statusCode: 502,
      statusMessage: 'Unable to reach the Telegram Bot API.'
    })
  }

  if (!response.ok) {
    throw createError({
      statusCode: 502,
      statusMessage: 'Telegram could not verify the bot connection.'
    })
  }

  return {
    connected: true,
    username: typeof response.result?.username === 'string'
      ? response.result.username
      : null
  }
})
