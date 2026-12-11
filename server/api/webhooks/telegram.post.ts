import { readBody } from 'h3'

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
  receiptImage: TelegramReceiptImage | null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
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
        width: typeof highestResolutionPhoto.width === 'number' ? highestResolutionPhoto.width : null,
        height: typeof highestResolutionPhoto.height === 'number' ? highestResolutionPhoto.height : null
      }
    : null

  return {
    updateId: value.update_id,
    chatId: String(chat.id),
    text: typeof message.text === 'string' ? message.text : null,
    receiptImage
  }
}

export default defineEventHandler(async (event) => {
  try {
    const { telegramBotToken } = useRuntimeConfig(event)
    const update = normalizeTelegramUpdate(await readBody<unknown>(event))

    if (update?.receiptImage && telegramBotToken) {
      const receiptImageForIngestion = {
        updateId: update.updateId,
        chatId: update.chatId,
        fileId: update.receiptImage.fileId,
        fileUniqueId: update.receiptImage.fileUniqueId,
        width: update.receiptImage.width,
        height: update.receiptImage.height
      }
      void receiptImageForIngestion
    }
  } catch {
    // Acknowledge malformed or unexpected updates so Telegram does not retry them.
  }

  return { ok: true }
})
