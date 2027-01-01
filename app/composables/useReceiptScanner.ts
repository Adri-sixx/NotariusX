const ACCEPTED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])
const MAX_INPUT_BYTES = 20 * 1024 * 1024
const MAX_OUTPUT_BYTES = 8 * 1024 * 1024

export function useReceiptScanner() {
  function validateFile(file: File) {
    if (!ACCEPTED_TYPES.has(file.type)) {
      return 'Choose a JPEG, PNG, or WebP image.'
    }

    if (file.size > MAX_INPUT_BYTES) {
      return 'The image exceeds the 20 MB upload limit.'
    }

    return ''
  }

  async function compressImage(file: File) {
    const validationError = validateFile(file)
    if (validationError) {
      throw new Error(validationError)
    }

    const bitmap = await createImageBitmap(file)
    const maxDimension = 1600
    const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height))
    const width = Math.max(1, Math.round(bitmap.width * scale))
    const height = Math.max(1, Math.round(bitmap.height * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height

    const context = canvas.getContext('2d')
    if (!context) {
      bitmap.close()
      throw new Error('The receipt image could not be processed.')
    }

    context.drawImage(bitmap, 0, 0, width, height)
    bitmap.close()

    const outputType = file.type === 'image/png' ? 'image/webp' : file.type
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        result => result ? resolve(result) : reject(new Error('The receipt image could not be compressed.')),
        outputType,
        0.82
      )
    })

    if (blob.size > MAX_OUTPUT_BYTES) {
      throw new Error('The compressed image is too large. Choose a smaller photo.')
    }

    const extension = outputType === 'image/webp' ? 'webp' : outputType === 'image/png' ? 'png' : 'jpg'
    return new File([blob], `receipt.${extension}`, { type: outputType })
  }

  return { compressImage, validateFile }
}
