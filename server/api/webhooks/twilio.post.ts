import { defineEventHandler, readBody, setHeader, setResponseStatus } from 'h3'

type TwilioPayload = Record<string, unknown>

type TwilioMediaAttachment = {
  index: number
  url: string | null
  contentType: string | null
  filename: string | null
}

const MAX_MEDIA_ATTACHMENTS = 100
const TWIML_RESPONSE = '<Response></Response>'

function isRecord(value: unknown): value is TwilioPayload {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function getString(payload: TwilioPayload, key: string): string | null {
  const value = payload[key]

  return typeof value === 'string' ? value : null
}

function getSecureMediaUrl(value: string | null): string | null {
  if (!value) {
    return null
  }

  try {
    const url = new URL(value)

    if (url.protocol !== 'https:' || url.username || url.password) {
      return null
    }

    return url.toString()
  } catch {
    return null
  }
}

function collectMediaAttachments(payload: TwilioPayload, mediaCount: number): TwilioMediaAttachment[] {
  const attachmentCount = Math.min(Math.floor(mediaCount), MAX_MEDIA_ATTACHMENTS)
  const attachments: TwilioMediaAttachment[] = []

  for (let index = 0; index < attachmentCount; index += 1) {
    attachments.push({
      index,
      url: getSecureMediaUrl(getString(payload, `MediaUrl${index}`)),
      contentType: getString(payload, `MediaContentType${index}`),
      filename: getString(payload, `MediaFilename${index}`)
    })
  }

  return attachments
}

export default defineEventHandler(async (event) => {
  setHeader(event, 'Content-Type', 'text/xml')
  setResponseStatus(event, 200)

  try {
    const body: unknown = await readBody(event)
    const payload = isRecord(body) ? body : {}
    const declaredMediaCount = Number(payload.NumMedia)
    const mediaCount = Number.isFinite(declaredMediaCount) && declaredMediaCount > 0
      ? declaredMediaCount
      : 0
    const attachments = collectMediaAttachments(payload, mediaCount)

    console.info('[twilio-webhook] Incoming WhatsApp message received.', {
      fromPresent: Boolean(getString(payload, 'From')),
      toPresent: Boolean(getString(payload, 'To')),
      bodyLength: getString(payload, 'Body')?.length ?? 0,
      messageSidPresent: Boolean(getString(payload, 'MessageSid')),
      mediaCount: Math.floor(mediaCount),
      mediaAttachments: attachments.map(attachment => ({
        index: attachment.index,
        contentType: attachment.contentType,
        filenamePresent: Boolean(attachment.filename),
        urlPresent: Boolean(attachment.url)
      })),
      mediaAttachmentsTruncated: Math.floor(mediaCount) > MAX_MEDIA_ATTACHMENTS
    })
  } catch (error) {
    console.error('[twilio-webhook] Failed to process incoming WhatsApp message.', {
      errorType: error instanceof Error ? error.name : typeof error
    })
  }

  return TWIML_RESPONSE
})
