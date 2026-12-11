import { serverSupabaseServiceRole } from '#supabase/server'
import { readBody } from 'h3'
import type { TelegramDatabase } from '../../utils/telegram-database'

type TelegramReceiptImage = {
  fileId: string
  fileUniqueId: string | null
  width: number | null
  height: number | null
}

type TelegramIncomingUpdate = {
  updateId: number
  chatId: string
  text: string | null
  caption: string | null
  receiptImage: TelegramReceiptImage | null
}

type TelegramApiResponse = {
  ok: boolean
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function getErrorDetails(error: unknown) {
  const details: Record<string, string> = {}

  if (error instanceof Error) {
    details.name = error.name
    details.message = error.message
    if (error.stack) {
      details.stack = error.stack
    }
  }

  if (isRecord(error)) {
    for (const field of ['code', 'message', 'details', 'hint']) {
      if (typeof error[field] === 'string') {
        details[field] = error[field]
      }
    }
  }

  return Object.keys(details).length > 0
    ? details
    : { message: String(error) }
}

function normalizeTelegramUpdate(value: unknown): TelegramIncomingUpdate | null {
  if (
    !isRecord(value)
    || typeof value.update_id !== 'number'
    || !Number.isSafeInteger(value.update_id)
    || !isRecord(value.message)
  ) {
    return null
  }

  const message = value.message
  const chat = message.chat

  if (
    !isRecord(chat)
    || (
      typeof chat.id !== 'string'
      && (typeof chat.id !== 'number' || !Number.isSafeInteger(chat.id))
    )
    || (typeof chat.id === 'string' && chat.id.length === 0)
  ) {
    return null
  }

  const photos = Array.isArray(message.photo) ? message.photo : []
  const highestResolutionPhoto = photos[photos.length - 1]
  const receiptImage = isRecord(highestResolutionPhoto)
    && typeof highestResolutionPhoto.file_id === 'string'
    && highestResolutionPhoto.file_id.length > 0
    ? {
        fileId: highestResolutionPhoto.file_id,
        fileUniqueId: typeof highestResolutionPhoto.file_unique_id === 'string'
          ? highestResolutionPhoto.file_unique_id
          : null,
        width: typeof highestResolutionPhoto.width === 'number'
          && Number.isSafeInteger(highestResolutionPhoto.width)
          ? highestResolutionPhoto.width
          : null,
        height: typeof highestResolutionPhoto.height === 'number'
          && Number.isSafeInteger(highestResolutionPhoto.height)
          ? highestResolutionPhoto.height
          : null
      }
    : null

  return {
    updateId: value.update_id,
    chatId: String(chat.id),
    text: typeof message.text === 'string' ? message.text : null,
    caption: typeof message.caption === 'string' ? message.caption : null,
    receiptImage
  }
}

async function sendTelegramMessage(token: string, chatId: string, text: string) {
  const response = await $fetch<TelegramApiResponse>(
    `https://api.telegram.org/bot${token}/sendMessage`,
    {
      method: 'POST',
      body: {
        chat_id: chatId,
        text
      }
    }
  )

  if (!response.ok) {
    throw new Error('Telegram rejected the sendMessage request.')
  }
}

async function replySafely(token: string, chatId: string, text: string) {
  try {
    await sendTelegramMessage(token, chatId, text)
  } catch {
    console.error('[Telegram webhook] Sending a chat reply failed.')
  }
}

async function queueReceiptImage(
  event: Parameters<typeof serverSupabaseServiceRole>[0],
  update: TelegramIncomingUpdate,
  image: TelegramReceiptImage
) {
  const config = useRuntimeConfig(event)

  if (!config.public.supabase.url) {
    throw new Error('Supabase URL is missing. Set NUXT_PUBLIC_SUPABASE_URL at runtime.')
  }

  if (!config.supabase.secretKey && !config.supabase.serviceKey) {
    throw new Error('Supabase server key is missing. Set NUXT_SUPABASE_SECRET_KEY at runtime.')
  }

  const supabase = serverSupabaseServiceRole<TelegramDatabase>(event)
  const { error } = await supabase
    .from('telegram_receipt_queue')
    .upsert({
      update_id: update.updateId,
      chat_id: update.chatId,
      file_id: image.fileId,
      file_unique_id: image.fileUniqueId,
      caption: update.caption,
      photo_width: image.width,
      photo_height: image.height
    }, {
      onConflict: 'update_id',
      ignoreDuplicates: true
    })

  if (error) {
    throw error
  }
}

export default defineEventHandler(async (event) => {
  try {
    const { telegramBotToken } = useRuntimeConfig(event)
    const update = normalizeTelegramUpdate(await readBody<unknown>(event))

    if (!update || !telegramBotToken) {
      return { ok: true }
    }

    if (update.receiptImage) {
      try {
        await queueReceiptImage(event, update, update.receiptImage)
      } catch (error) {
        console.error(`[Telegram webhook] Could not queue the receipt photo: ${JSON.stringify({
          updateId: update.updateId,
          ...getErrorDetails(error)
        })}`)
        await replySafely(
          telegramBotToken,
          update.chatId,
          'I could not queue that receipt photo just now. Please try sending it again.'
        )
        return { ok: true }
      }

      await replySafely(
        telegramBotToken,
        update.chatId,
        'Receipt photo received and safely queued for processing.'
      )
    } else if (update.text) {
      const reply = update.text === '/start'
        ? 'Welcome to NotariusX. Send me a receipt photo and I will add it to the processing queue.'
        : 'Thanks for your message. Send a receipt photo and I will add it to the processing queue.'

      await replySafely(telegramBotToken, update.chatId, reply)
    }
  } catch (error) {
    console.error(`[Telegram webhook] Could not process the incoming update: ${JSON.stringify(getErrorDetails(error))}`)
  }

  return { ok: true }
})
