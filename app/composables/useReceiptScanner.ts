const ACCEPTED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])
const MAX_INPUT_BYTES = 20 * 1024 * 1024
const MAX_OUTPUT_BYTES = 8 * 1024 * 1024

type ReceiptBounds = {
  left: number
  top: number
  right: number
  bottom: number
}

function detectReceiptBounds(canvas: HTMLCanvasElement): ReceiptBounds {
  const fallback: ReceiptBounds = { left: 0, top: 0, right: 1, bottom: 1 }
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context || canvas.width < 32 || canvas.height < 32) {
    return fallback
  }

  const { width, height } = canvas
  const pixels = context.getImageData(0, 0, width, height).data
  const gray = new Uint8Array(width * height)
  for (let index = 0; index < gray.length; index++) {
    const offset = index * 4
    gray[index] = Math.round(
      pixels[offset]! * 0.299
      + pixels[offset + 1]! * 0.587
      + pixels[offset + 2]! * 0.114
    )
  }

  const magnitude = new Uint8Array(width * height)
  const histogram = new Uint32Array(256)
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const index = y * width + x
      const gx
        = -gray[index - width - 1]! - 2 * gray[index - 1]! - gray[index + width - 1]!
          + gray[index - width + 1]! + 2 * gray[index + 1]! + gray[index + width + 1]!
      const gy
        = -gray[index - width - 1]! - 2 * gray[index - width]! - gray[index - width + 1]!
          + gray[index + width - 1]! + 2 * gray[index + width]! + gray[index + width + 1]!
      const value = Math.min(255, Math.round(Math.sqrt(gx * gx + gy * gy) / 4))
      magnitude[index] = value
      histogram[value]!++
    }
  }

  let accumulated = 0
  let edgePixelCount = 0
  for (let value = 1; value < 256; value++) {
    edgePixelCount += histogram[value]!
  }
  let threshold = 255
  for (let value = 1; value < 256; value++) {
    accumulated += histogram[value]!
    if (edgePixelCount > 0 && accumulated / edgePixelCount >= 0.78) {
      threshold = value
      break
    }
  }

  const rowEnergy = new Uint32Array(height)
  const columnEnergy = new Uint32Array(width)
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      if (magnitude[y * width + x]! >= threshold) {
        rowEnergy[y]!++
        columnEnergy[x]!++
      }
    }
  }

  function strongestIn(start: number, end: number, energy: Uint32Array, smoothing: number) {
    let bestIndex = start
    let bestScore = -1
    for (let index = start; index <= end; index++) {
      let score = 0
      for (let offset = -smoothing; offset <= smoothing; offset++) {
        const position = index + offset
        if (position >= 0 && position < energy.length) {
          score += energy[position]!
        }
      }
      if (score > bestScore) {
        bestScore = score
        bestIndex = index
      }
    }
    return bestIndex
  }

  const top = strongestIn(
    Math.floor(height * 0.06),
    Math.floor(height * 0.42),
    rowEnergy,
    Math.max(2, Math.floor(height * 0.008))
  )
  const bottom = strongestIn(
    Math.floor(height * 0.58),
    Math.floor(height * 0.94),
    rowEnergy,
    Math.max(2, Math.floor(height * 0.008))
  )
  const left = strongestIn(
    Math.floor(width * 0.06),
    Math.floor(width * 0.42),
    columnEnergy,
    Math.max(2, Math.floor(width * 0.008))
  )
  const right = strongestIn(
    Math.floor(width * 0.58),
    Math.floor(width * 0.94),
    columnEnergy,
    Math.max(2, Math.floor(width * 0.008))
  )

  const detectedWidth = right - left
  const detectedHeight = bottom - top
  if (
    detectedWidth < width * 0.24
    || detectedHeight < height * 0.30
    || detectedWidth > width * 1.08
    || detectedHeight > height * 1.08
  ) {
    return fallback
  }

  const padding = 2
  return {
    left: Math.max(0, (left - padding) / width),
    top: Math.max(0, (top - padding) / height),
    right: Math.min(1, (right + padding) / width),
    bottom: Math.min(1, (bottom + padding) / height)
  }
}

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

  async function captureVideoFrame(video: HTMLVideoElement, stage: HTMLElement) {
    if (!video.videoWidth || !video.videoHeight) {
      throw new Error('The camera stream is not ready yet.')
    }

    const videoRect = video.getBoundingClientRect()
    const stageRect = stage.getBoundingClientRect()
    const guideX = 0.09
    const guideY = 0.16
    const guideWidth = 0.82
    const guideHeight = 0.68
    const frameLeft = stageRect.left + stageRect.width * guideX
    const frameTop = stageRect.top + stageRect.height * guideY
    const frameWidth = stageRect.width * guideWidth
    const frameHeight = stageRect.height * guideHeight

    const scale = Math.max(
      videoRect.width / video.videoWidth,
      videoRect.height / video.videoHeight
    )
    const renderedWidth = video.videoWidth * scale
    const renderedHeight = video.videoHeight * scale
    const offsetX = (videoRect.width - renderedWidth) / 2
    const offsetY = (videoRect.height - renderedHeight) / 2

    let guideSourceX = ((frameLeft - videoRect.left - offsetX) / scale)
    let guideSourceY = ((frameTop - videoRect.top - offsetY) / scale)
    let guideSourceWidth = frameWidth / scale
    let guideSourceHeight = frameHeight / scale

    guideSourceX = Math.max(0, Math.min(guideSourceX, video.videoWidth))
    guideSourceY = Math.max(0, Math.min(guideSourceY, video.videoHeight))
    guideSourceWidth = Math.max(1, Math.min(guideSourceWidth, video.videoWidth - guideSourceX))
    guideSourceHeight = Math.max(1, Math.min(guideSourceHeight, video.videoHeight - guideSourceY))

    const temporaryCanvas = document.createElement('canvas')
    const analysisScale = Math.min(
      1,
      640 / Math.max(guideSourceWidth, guideSourceHeight)
    )
    temporaryCanvas.width = Math.max(1, Math.round(guideSourceWidth * analysisScale))
    temporaryCanvas.height = Math.max(1, Math.round(guideSourceHeight * analysisScale))
    const temporaryContext = temporaryCanvas.getContext('2d', { willReadFrequently: true })
    if (!temporaryContext) {
      throw new Error('Unable to prepare the receipt frame.')
    }

    temporaryContext.drawImage(
      video,
      guideSourceX,
      guideSourceY,
      guideSourceWidth,
      guideSourceHeight,
      0,
      0,
      temporaryCanvas.width,
      temporaryCanvas.height
    )

    const detection = detectReceiptBounds(temporaryCanvas)
    const sourceX = guideSourceX + detection.left * guideSourceWidth
    const sourceY = guideSourceY + detection.top * guideSourceHeight
    const sourceWidth = (detection.right - detection.left) * guideSourceWidth
    const sourceHeight = (detection.bottom - detection.top) * guideSourceHeight

    const paddingX = sourceWidth * 0.025
    const paddingY = sourceHeight * 0.035
    const paddedX = Math.max(0, sourceX - paddingX)
    const paddedY = Math.max(0, sourceY - paddingY)
    const paddedRight = Math.min(video.videoWidth, sourceX + sourceWidth + paddingX)
    const paddedBottom = Math.min(video.videoHeight, sourceY + sourceHeight + paddingY)
    const croppedWidth = Math.max(1, paddedRight - paddedX)
    const croppedHeight = Math.max(1, paddedBottom - paddedY)

    const canvas = document.createElement('canvas')
    const outputScale = Math.min(1, 1600 / Math.max(croppedWidth, croppedHeight))
    canvas.width = Math.max(1, Math.round(croppedWidth * outputScale))
    canvas.height = Math.max(1, Math.round(croppedHeight * outputScale))
    const context = canvas.getContext('2d')
    if (!context) {
      throw new Error('Unable to capture the receipt. Try uploading a photo.')
    }

    context.drawImage(
      video,
      paddedX,
      paddedY,
      croppedWidth,
      croppedHeight,
      0,
      0,
      canvas.width,
      canvas.height
    )

    const blob = await new Promise<Blob | null>(resolve =>
      canvas.toBlob(resolve, 'image/jpeg', 0.82)
    )
    if (!blob) {
      throw new Error('Unable to capture the receipt. Try uploading a photo.')
    }

    return new File([blob], 'receipt-webcam.jpg', { type: 'image/jpeg' })
  }

  return { captureVideoFrame, compressImage, validateFile }
}
