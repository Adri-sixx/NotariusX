import { serverSupabaseUser } from '#supabase/server'
import { readMultipartFormData } from 'h3'
import {
  arrayBufferToBase64,
  extractReceiptImage,
  ingestReceiptImage
} from '../../utils/receipt-processor'

const MAX_IMAGE_BYTES = 20 * 1024 * 1024
const SUPPORTED_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp'
])
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function hasValidImageSignature(data: Uint8Array, mimeType: string) {
  if (mimeType === 'image/jpeg') {
    return data.length >= 3
      && data[0] === 0xFF
      && data[1] === 0xD8
      && data[2] === 0xFF
  }

  if (mimeType === 'image/png') {
    return data.length >= 8
      && data[0] === 0x89
      && data[1] === 0x50
      && data[2] === 0x4E
      && data[3] === 0x47
      && data[4] === 0x0D
      && data[5] === 0x0A
      && data[6] === 0x1A
      && data[7] === 0x0A
  }

  return data.length >= 12
    && data[0] === 0x52
    && data[1] === 0x49
    && data[2] === 0x46
    && data[3] === 0x46
    && data[8] === 0x57
    && data[9] === 0x45
    && data[10] === 0x42
    && data[11] === 0x50
}

function createImageDataUrl(data: Uint8Array, mimeType: string) {
  const buffer = new ArrayBuffer(data.byteLength)
  new Uint8Array(buffer).set(data)

  return `data:${mimeType};base64,${arrayBufferToBase64(buffer)}`
}

export default defineEventHandler(async (event) => {
  const user = await serverSupabaseUser(event)

  if (!user) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Sign in to ingest a receipt.'
    })
  }

  const parts = await readMultipartFormData(event)
  const imagePart = parts?.find(part =>
    (part.name === 'image' || part.name === 'file')
    && part.data.length > 0
  )

  if (!imagePart) {
    throw createError({
      statusCode: 400,
      statusMessage: 'An image upload is required.'
    })
  }

  const mimeType = imagePart.type?.toLowerCase()

  if (!mimeType || !SUPPORTED_IMAGE_TYPES.has(mimeType)) {
    throw createError({
      statusCode: 415,
      statusMessage: 'The image must be a JPEG, PNG, or WebP file.'
    })
  }

  if (imagePart.data.length > MAX_IMAGE_BYTES) {
    throw createError({
      statusCode: 413,
      statusMessage: 'The image exceeds the 20 MB upload limit.'
    })
  }

  if (!hasValidImageSignature(imagePart.data, mimeType)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'The uploaded image buffer is invalid.'
    })
  }

  const captionPart = parts?.find(part => part.name === 'caption')
  const caption = captionPart
    ? new TextDecoder().decode(captionPart.data).trim() || null
    : null
  const previewPart = parts?.find(part => part.name === 'preview')
  const preview = previewPart
    ? new TextDecoder().decode(previewPart.data).trim() === 'true'
    : false
  const imageDataUrl = createImageDataUrl(imagePart.data, mimeType)
  const idempotencyKey = getHeader(event, 'idempotency-key')

  if (idempotencyKey && !UUID_PATTERN.test(idempotencyKey)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'The idempotency-key header must be a UUID.'
    })
  }

  if (preview) {
    const details = await extractReceiptImage(event, imageDataUrl)
    return { receipt: details }
  }

  const details = await ingestReceiptImage(
    event,
    imageDataUrl,
    caption,
    idempotencyKey || undefined
  )

  return { receipt: details }
})
