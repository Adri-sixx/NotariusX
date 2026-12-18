import { processQueuedTelegramReceipts } from '../../utils/telegram-receipt-processor'

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  const providedSecret = getHeader(event, 'x-telegram-process-secret')

  if (!config.telegramProcessSecret) {
    throw createError({
      statusCode: 503,
      statusMessage: 'Telegram receipt processing is not configured.'
    })
  }

  if (!providedSecret || providedSecret !== config.telegramProcessSecret) {
    throw createError({
      statusCode: 401,
      statusMessage: 'A valid process secret is required.'
    })
  }

  return await processQueuedTelegramReceipts(event)
})
