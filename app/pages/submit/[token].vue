<script setup lang="ts">
/* eslint-disable better-tailwindcss/no-unknown-classes */
import type { ReceiptScanResponse, ReceiptScanStatus } from '~/../shared/receipt-scan'

type SubmitAccess = {
  member: { id: string, name: string }
  workspace: { id: string, business_name: string }
}

const route = useRoute()
const token = String(route.params.token ?? '')
const access = ref<SubmitAccess | null>(null)
const accessError = ref('')
const loadingAccess = ref(true)
const photoFile = ref<File | null>(null)
const previewUrl = ref('')
const scanState = ref<ReceiptScanStatus>('idle')
const submitting = ref(false)
const formError = ref('')
const complete = ref(false)
const zoomOpen = ref(false)
const captureInputRef = ref<HTMLInputElement | null>(null)
const galleryInputRef = ref<HTMLInputElement | null>(null)
const receiptUrl = ref('')
const scanConfidence = ref<number | null>(null)
const webcamOpen = ref(false)
const videoRef = ref<HTMLVideoElement | null>(null)
const cameraStageRef = ref<HTMLElement | null>(null)
const cameraDevices = ref<MediaDeviceInfo[]>([])
const selectedCameraId = ref('')
const cameraReady = ref(false)
const cameraMessage = ref('')
const cameraCapturePending = ref(false)
const isMobile = ref(false)
let webcamStream: MediaStream | null = null
let lastScanFile: File | null = null
const { captureVideoFrame, compressImage, validateFile } = useReceiptScanner()

function getLocalTime() {
  const now = new Date()
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
}

function resetLocalTime() {
  form.transactionTime = getLocalTime()
}

const form = reactive({
  merchantName: '',
  receiptNumber: '',
  transactionDate: '',
  transactionTime: getLocalTime(),
  totalAmount: '',
  taxOrService: '0',
  currencyCode: 'USD',
  category: 'Other',
  notes: ''
})

useHead({
  title: 'Submit Receipt',
  meta: [
    { name: 'viewport', content: 'width=device-width, initial-scale=1, maximum-scale=1' }
  ]
})

onMounted(async () => {
  isMobile.value = window.matchMedia('(max-width: 767px)').matches
  resetLocalTime()
  try {
    access.value = await $fetch<SubmitAccess>(`/api/submit/${encodeURIComponent(token)}`)
  } catch (error) {
    accessError.value = error instanceof Error
      ? error.message
      : 'Access denied. This submit link is invalid or inactive.'
  } finally {
    loadingAccess.value = false
  }
})

onBeforeUnmount(() => {
  if (previewUrl.value) {
    URL.revokeObjectURL(previewUrl.value)
  }
  stopWebcam()
})

async function handlePhotoChange(event: Event) {
  const input = event.target
  if (!(input instanceof HTMLInputElement) || !input.files?.[0]) {
    return
  }

  const file = input.files[0]
  input.value = ''
  await processPhotoFile(file)
}

async function processPhotoFile(file: File) {
  formError.value = ''
  lastScanFile = file
  const validationError = validateFile(file)
  if (validationError) {
    formError.value = validationError
    scanState.value = 'failed'
    return
  }

  scanState.value = 'scanning'
  let preparedFile: File
  try {
    preparedFile = await compressImage(file)
  } catch (error) {
    formError.value = error instanceof Error
      ? error.message
      : 'Unable to prepare the receipt image.'
    scanState.value = 'failed'
    return
  }

  setPreview(preparedFile)
  photoFile.value = preparedFile
  receiptUrl.value = previewUrl.value

  try {
    const body = new FormData()
    body.append('image', preparedFile)
    body.append('preview', 'true')
    const response = await $fetch<ReceiptScanResponse>(
      `/api/submit/${encodeURIComponent(token)}/extract`,
      { method: 'POST', body, timeout: 30000 }
    )
    const receipt = response.receipt
    form.merchantName = receipt.merchant
    form.receiptNumber = receipt.receipt_number || ''
    form.transactionDate = receipt.date
    if (/^([01]\d|2[0-3]):[0-5]\d$/.test(receipt.time || '')) {
      form.transactionTime = receipt.time
    } else {
      resetLocalTime()
    }
    form.totalAmount = String(receipt.total_amount)
    form.taxOrService = String(receipt.tax_amount)
    form.currencyCode = /^[A-Z]{3}$/.test(receipt.currency)
      ? receipt.currency
      : 'USD'
    form.category = receipt.category
    form.notes = receipt.notes || ''
    scanConfidence.value = receipt.confidence
    receiptUrl.value = receipt.receipt_url || previewUrl.value
    scanState.value = 'review'
  } catch (error) {
    const timedOut = error instanceof Error
      && (
        error.name === 'AbortError'
        || /timed?\s*out|timeout/i.test(error.message)
      )
    formError.value = timedOut
      ? 'Scanning timed out. Try scanning again or continue with manual entry.'
      : error instanceof Error
        ? `Scan failed: ${error.message}`
        : 'Scan failed. Try scanning again or continue with manual entry.'
    scanState.value = 'failed'
  }
}

function setPreview(file: File) {
  if (previewUrl.value) {
    URL.revokeObjectURL(previewUrl.value)
  }
  previewUrl.value = URL.createObjectURL(file)
}

function openCapture() {
  void openWebcam()
}

function openGallery() {
  galleryInputRef.value?.click()
}

async function openWebcam() {
  formError.value = ''
  cameraMessage.value = ''
  cameraReady.value = false

  if (!navigator.mediaDevices?.getUserMedia) {
    formError.value = 'Live camera is unavailable. Upload a photo instead.'
    scanState.value = 'failed'
    galleryInputRef.value?.click()
    return
  }

  try {
    await startCamera(selectedCameraId.value)
    await refreshCameraDevices()
    webcamOpen.value = true
    await nextTick()
  } catch {
    stopWebcam()
    formError.value = 'Camera permission was denied or no camera stream appeared. Upload a photo instead.'
    scanState.value = 'failed'
    galleryInputRef.value?.click()
  }
}

async function refreshCameraDevices() {
  if (!navigator.mediaDevices?.enumerateDevices) {
    return
  }
  cameraDevices.value = (await navigator.mediaDevices.enumerateDevices())
    .filter(device => device.kind === 'videoinput')
}

async function startCamera(deviceId = '') {
  stopWebcam()
  cameraReady.value = false
  cameraMessage.value = ''
  const videoConstraints: MediaTrackConstraints = deviceId
    ? { deviceId: { exact: deviceId }, width: { ideal: 1920 }, height: { ideal: 1080 } }
    : { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }

  webcamStream = await navigator.mediaDevices.getUserMedia({
    video: videoConstraints,
    audio: false
  })
  if (!webcamStream.getVideoTracks().length) {
    throw new Error('No camera stream appeared.')
  }

  const activeTrack = webcamStream.getVideoTracks()[0]
  selectedCameraId.value = activeTrack?.getSettings().deviceId || deviceId
  webcamOpen.value = true
  await nextTick()

  if (videoRef.value) {
    videoRef.value.srcObject = webcamStream
    await videoRef.value.play()
  }
}

async function handleCameraChange(event: Event) {
  const select = event.target
  if (!(select instanceof HTMLSelectElement)) {
    return
  }
  selectedCameraId.value = select.value
  try {
    await startCamera(select.value)
  } catch {
    cameraReady.value = false
    cameraMessage.value = 'The selected camera did not start. Choose another camera or upload a photo.'
  }
}

function handleCameraReady() {
  cameraReady.value = true
  cameraMessage.value = ''
}

function handleCameraError() {
  cameraReady.value = false
  cameraMessage.value = 'No live video stream appeared. Check the camera source or choose another camera.'
}

function stopWebcam() {
  webcamStream?.getTracks().forEach(track => track.stop())
  webcamStream = null
  cameraReady.value = false
  if (videoRef.value) {
    videoRef.value.srcObject = null
  }
  webcamOpen.value = false
}

watch(webcamOpen, (open) => {
  if (!open && webcamStream) {
    webcamStream.getTracks().forEach(track => track.stop())
    webcamStream = null
  }
})

async function captureWebcam() {
  if (cameraCapturePending.value) {
    return
  }

  const video = videoRef.value
  const stage = cameraStageRef.value
  if (!video || !stage || !webcamStream) {
    cameraMessage.value = 'No live video stream appeared. Check the camera source or choose another camera.'
    return
  }

  cameraCapturePending.value = true
  try {
    const file = await captureVideoFrame(video, stage)
    stopWebcam()
    await processPhotoFile(file)
  } catch (error) {
    formError.value = error instanceof Error
      ? error.message
      : 'Unable to capture the receipt. Try uploading a photo.'
    scanState.value = 'failed'
  } finally {
    cameraCapturePending.value = false
  }
}

async function retryScan() {
  if (lastScanFile) {
    await processPhotoFile(lastScanFile)
  }
}

function continueManual() {
  scanState.value = 'idle'
  formError.value = ''
  scanConfidence.value = null
  resetLocalTime()
}

async function submitReceipt() {
  if (!photoFile.value) {
    formError.value = 'Upload a receipt photo before submitting.'
    return
  }

  submitting.value = true
  formError.value = ''

  try {
    const body = new FormData()
    body.append('image', photoFile.value)
    body.append('merchant_name', form.merchantName)
    body.append('receipt_number', form.receiptNumber)
    body.append('transaction_date', form.transactionDate)
    body.append('transaction_time', form.transactionTime)
    body.append('total_amount', form.totalAmount)
    body.append('tax_or_service', form.taxOrService)
    body.append('currency_code', form.currencyCode)
    body.append('category', form.category)
    body.append('notes', form.notes)
    body.append('receipt_url', receiptUrl.value)

    await $fetch(`/api/submit/${encodeURIComponent(token)}/submit`, {
      method: 'POST',
      body
    })
    complete.value = true
  } catch (error) {
    formError.value = error instanceof Error
      ? error.message
      : 'Unable to submit the receipt. Please try again.'
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <main class="submit-page">
    <section class="submit-shell">
      <header class="submit-header">
        <p>NOTARIUSX</p>
        <span>RECEIPT SUBMISSION</span>
      </header>

      <div
        v-if="loadingAccess"
        class="submit-state"
      >
        <UIcon
          name="i-lucide-loader-circle"
          class="spin"
        />
        <p>Validating submit link...</p>
      </div>

      <div
        v-else-if="accessError"
        class="submit-state denied"
        role="alert"
      >
        <UIcon name="i-lucide-shield-x" />
        <h1>Access denied</h1>
        <p>{{ accessError }}</p>
      </div>

      <div
        v-else-if="complete"
        class="submit-state complete"
        role="status"
      >
        <UIcon name="i-lucide-circle-check" />
        <h1>Receipt submitted</h1>
        <p>Your receipt is now PENDING for owner review.</p>
      </div>

      <template v-else-if="access">
        <div class="member-heading">
          <p>Submit receipt for</p>
          <h1>{{ access.workspace.business_name }}</h1>
          <span>{{ access.member.name }}</span>
        </div>

        <div class="photo-picker">
          <div
            v-if="!previewUrl"
            class="photo-input"
          >
            <div class="photo-placeholder">
              <UIcon name="i-lucide-camera" />
              <strong>Scan receipt</strong>
              <span>Choose camera or gallery</span>
            </div>
          </div>
          <img
            v-else
            class="photo-preview"
            :src="previewUrl"
            alt="Receipt preview"
          >
          <div
            v-if="!previewUrl"
            class="photo-actions"
          >
            <UButton
              type="button"
              color="neutral"
              @click.stop="openCapture"
            >
              <UIcon name="i-lucide-camera" />
              {{ isMobile ? 'Scan camera' : 'Scan webcam' }}
            </UButton>
            <UButton
              type="button"
              color="neutral"
              variant="outline"
              @click.stop="openGallery"
            >
              <UIcon name="i-lucide-image-up" />
              Choose from gallery
            </UButton>
          </div>
          <input
            ref="captureInputRef"
            class="capture-file-input"
            type="file"
            accept="image/*"
            capture="environment"
            @change="handlePhotoChange"
          >
          <input
            ref="galleryInputRef"
            class="gallery-file-input"
            type="file"
            accept="image/*"
            @change="handlePhotoChange"
          >
          <UButton
            v-if="previewUrl"
            type="button"
            color="neutral"
            variant="solid"
            class="photo-zoom-button"
            aria-label="Enlarge receipt photo"
            @click="zoomOpen = true"
          >
            <UIcon name="i-lucide-search" />
            Zoom
          </UButton>
          <div
            v-if="scanState === 'scanning'"
            class="extracting"
          >
            <UIcon
              name="i-lucide-loader-circle"
              class="spin"
            />
            Scanning receipt...
          </div>
        </div>

        <UModal
          v-model:open="webcamOpen"
          :ui="{ content: 'camera-modal-content' }"
          title="Live receipt scan"
        >
          <template #body>
            <div class="camera-device-picker">
              <label for="submit-camera-select">Camera</label>
              <select
                id="submit-camera-select"
                :value="selectedCameraId"
                :disabled="cameraDevices.length === 0"
                @change="handleCameraChange"
              >
                <option
                  value=""
                  disabled
                >
                  {{ cameraDevices.length ? 'Select a camera' : 'Detecting cameras...' }}
                </option>
                <option
                  v-for="(device, index) in cameraDevices"
                  :key="device.deviceId"
                  :value="device.deviceId"
                >
                  {{ device.label || `Camera ${index + 1}` }}
                </option>
              </select>
            </div>
            <p
              v-if="cameraMessage"
              class="camera-fallback"
              role="status"
            >
              {{ cameraMessage }}
            </p>
            <div
              ref="cameraStageRef"
              class="webcam-stage"
              role="button"
              tabindex="0"
              aria-label="Capture and scan receipt"
              :aria-busy="cameraCapturePending"
              @click="captureWebcam"
              @keydown.enter.prevent="captureWebcam"
              @keydown.space.prevent="captureWebcam"
            >
              <video
                ref="videoRef"
                class="webcam-video"
                autoplay
                playsinline
                @canplay="handleCameraReady"
                @playing="handleCameraReady"
                @error="handleCameraError"
              />
              <div
                class="receipt-frame"
                aria-hidden="true"
              >
                <span class="grid-line vertical one" />
                <span class="grid-line vertical two" />
                <span class="grid-line horizontal one" />
                <span class="grid-line horizontal two" />
              </div>
            </div>
            <div class="camera-actions">
              <UButton
                type="button"
                color="neutral"
                :loading="cameraCapturePending"
                :disabled="cameraCapturePending"
                @click="captureWebcam"
              >
                <UIcon name="i-lucide-scan-line" />
                Capture & scan
              </UButton>
              <UButton
                type="button"
                color="neutral"
                variant="outline"
                @click="stopWebcam"
              >
                Cancel
              </UButton>
            </div>
          </template>
        </UModal>

        <UModal
          v-model:open="zoomOpen"
          :ui="{ content: 'zoom-modal-content' }"
          title="Receipt photo"
        >
          <template #body>
            <img
              v-if="previewUrl"
              class="zoomed-photo"
              :src="previewUrl"
              alt="Enlarged receipt preview"
            >
          </template>
        </UModal>

        <UForm
          :state="form"
          class="submit-form"
          @submit="submitReceipt"
        >
          <p
            v-if="scanState === 'review'"
            class="review-notice"
            role="status"
          >
            Review and edit the extracted details before submitting.
          </p>
          <p
            v-else-if="scanState === 'failed'"
            class="review-notice manual-notice"
            role="status"
          >
            Scan unavailable. Upload a photo or enter the details manually.
          </p>
          <p
            v-if="scanState === 'failed'"
            class="scan-actions"
          >
            <UButton
              type="button"
              color="neutral"
              variant="outline"
              :disabled="!lastScanFile"
              @click="retryScan"
            >
              Coba scan lagi
            </UButton>
            <UButton
              type="button"
              color="neutral"
              variant="soft"
              @click="continueManual"
            >
              Lanjut isi manual
            </UButton>
          </p>
          <UFormField
            label="Merchant"
            name="merchantName"
            required
            :class="{ 'low-confidence-field': scanConfidence !== null && scanConfidence < 0.7 }"
          >
            <UInput
              v-model="form.merchantName"
              required
            />
          </UFormField>
          <UFormField
            label="Date"
            name="transactionDate"
            required
            :class="{ 'low-confidence-field': scanConfidence !== null && scanConfidence < 0.7 }"
          >
            <UInput
              v-model="form.transactionDate"
              type="date"
              required
            />
          </UFormField>
          <UFormField
            label="Total"
            name="totalAmount"
            required
            :class="{ 'low-confidence-field': scanConfidence !== null && scanConfidence < 0.7 }"
          >
            <UInput
              v-model="form.totalAmount"
              type="number"
              min="0"
              step="0.01"
              required
            />
          </UFormField>
          <UFormField
            label="Tax"
            name="taxOrService"
            :class="{ 'low-confidence-field': scanConfidence !== null && scanConfidence < 0.7 }"
          >
            <UInput
              v-model="form.taxOrService"
              type="number"
              min="0"
              step="0.01"
            />
          </UFormField>
          <UFormField
            label="Category"
            name="category"
            required
            :class="{ 'low-confidence-field': scanConfidence !== null && scanConfidence < 0.7 }"
          >
            <UInput
              v-model="form.category"
              required
            />
          </UFormField>
          <UFormField
            label="Notes"
            name="notes"
            class="notes-field"
          >
            <UTextarea
              v-model="form.notes"
              :rows="3"
            />
          </UFormField>

          <UFormField
            label="Currency"
            name="currencyCode"
            required
            :class="{ 'low-confidence-field': scanConfidence !== null && scanConfidence < 0.7 }"
          >
            <UInput
              v-model="form.currencyCode"
              maxlength="3"
              required
            />
          </UFormField>
          <UFormField
            label="Receipt number"
            name="receiptNumber"
          >
            <UInput v-model="form.receiptNumber" />
          </UFormField>
          <UFormField
            label="Time"
            name="transactionTime"
          >
            <UInput
              v-model="form.transactionTime"
              type="time"
            />
          </UFormField>

          <p
            v-if="formError"
            class="submit-error"
            role="alert"
          >
            {{ formError }}
          </p>
          <UButton
            type="submit"
            block
            color="neutral"
            :loading="submitting"
            :disabled="submitting || scanState === 'scanning'"
          >
            Submit Receipt
          </UButton>
        </UForm>
      </template>
    </section>
  </main>
</template>

<style scoped>
.submit-page {
  min-height: 100vh;
  background: #080a0f;
  color: #f5f7fb;
  font-family: Inter, "Helvetica Neue", Arial, sans-serif;
  padding: 16px;
}
.submit-shell { width: min(100%, 560px); margin: 0 auto; }
.submit-header {
  display: flex; justify-content: space-between; align-items: center;
  min-height: 54px; border-bottom: 1px solid rgba(255,255,255,.1);
  font-size: 10px; letter-spacing: .14em; color: #9da5b4;
}
.submit-header p { color: #fff; font-weight: 800; }
.submit-state {
  min-height: 70vh; display: grid; place-content: center; text-align: center;
  gap: 10px;
}
.submit-state h1 { margin: 12px 0 4px; font-size: 30px; }
.submit-state p { color: #aab1bf; }
.denied svg, .complete svg { width: 44px; height: 44px; margin: auto; color: #ef9a9a; }
.complete svg { color: #7ed9a8; }
.member-heading { padding: 24px 0 18px; }
.member-heading p { margin: 0; color: #8da4ca; font-size: 11px; text-transform: uppercase; letter-spacing: .12em; }
.member-heading h1 { margin: 6px 0 2px; font-size: clamp(24px, 8vw, 36px); }
.member-heading span { color: #aab1bf; font-size: 13px; }
.photo-picker {
  position: relative; display: block; height: 220px; overflow: hidden;
  border: 1px solid rgba(255,255,255,.14); background: #11151f; cursor: pointer;
}
.photo-input { display: block; width: 100%; height: 100%; cursor: pointer; }
.photo-input img { width: 100%; height: 100%; object-fit: contain; }
.photo-preview { display: block; width: 100%; height: 100%; object-fit: contain; }
.capture-file-input, .gallery-file-input { display: none; }
.photo-actions {
  position: absolute; left: 12px; right: 12px; bottom: 12px; z-index: 5;
  display: grid; grid-template-columns: 1fr 1fr; gap: 8px;
}
.webcam-stage {
  position: relative;
  width: 100%;
  min-height: 320px;
  max-height: 70vh;
  overflow: hidden;
  background: #050608;
  cursor: crosshair;
}
.camera-device-picker {
  display: grid;
  grid-template-columns: auto 1fr;
  align-items: center;
  gap: 10px;
  padding-bottom: 10px;
  color: #c7cede;
  font-size: 13px;
}
.camera-device-picker select {
  min-width: 0;
  min-height: 38px;
  border: 1px solid rgba(255,255,255,.18);
  border-radius: 4px;
  background: #11151f;
  color: #f7f8fb;
  padding: 7px 10px;
}
.camera-fallback {
  margin: 0 0 10px;
  color: #ffd8a8;
  font-size: 13px;
}
.webcam-video {
  display: block;
  width: 100%;
  min-height: 320px;
  max-height: 70vh;
  object-fit: cover;
}
.receipt-frame {
  position: absolute;
  left: 9%;
  top: 16%;
  width: 82%;
  height: 68%;
  border: 2px solid #fff;
  box-shadow: 0 0 0 999px rgba(0,0,0,.42);
  pointer-events: none;
}
.grid-line {
  position: absolute;
  background: rgba(255,255,255,.58);
}
.grid-line.vertical {
  top: 0;
  bottom: 0;
  width: 1px;
}
.grid-line.vertical.one { left: 33.333%; }
.grid-line.vertical.two { left: 66.666%; }
.grid-line.horizontal {
  left: 0;
  right: 0;
  height: 1px;
}
.grid-line.horizontal.one { top: 33.333%; }
.grid-line.horizontal.two { top: 66.666%; }
.camera-actions {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  padding-top: 12px;
}
.photo-zoom-button {
  position: absolute; right: 12px; top: 12px; z-index: 5;
  min-height: 36px;
}
.zoomed-photo { display: block; width: 100%; max-height: 75vh; object-fit: contain; }
.photo-placeholder { height: 100%; display: grid; place-content: center; text-align: center; gap: 6px; color: #aab1bf; }
.photo-placeholder svg { width: 32px; height: 32px; margin: auto; color: #8caef3; }
.photo-placeholder strong { color: #fff; }
.extracting {
  position: absolute; left: 12px; right: 12px; bottom: 12px; z-index: 4;
  display: flex; justify-content: center; align-items: center; gap: 8px;
  min-height: 38px; background: rgba(8,10,15,.92); font-size: 12px;
}
.submit-form {
  display: grid; grid-template-columns: 1fr 1fr; gap: 12px;
  padding: 18px 0 32px;
}
.review-notice {
  grid-column: 1 / -1; margin: 0; padding: 10px 12px;
  border: 1px solid rgba(126,217,168,.35); background: rgba(126,217,168,.08);
  color: #bfe8d1; font-size: 12px;
}
.manual-notice {
  border-color: rgba(239,154,154,.35); background: rgba(239,154,154,.08);
  color: #efb4b4;
}
.scan-actions {
  grid-column: 1 / -1;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  margin: 0;
}
.submit-form :deep(.low-confidence-field) {
  padding: 6px;
  border: 1px solid rgba(251,191,36,.55);
  background: rgba(251,191,36,.06);
}
.submit-form :deep(.notes-field) { grid-column: 1 / -1; }
.submit-form :deep([name="merchantName"]), .submit-form :deep([name="category"]) { grid-column: 1 / -1; }
.submit-error { grid-column: 1 / -1; color: #ef9a9a; font-size: 12px; }
.submit-form :deep(button) { grid-column: 1 / -1; min-height: 48px; }
.spin { animation: spin 1s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
@media (max-width: 480px) {
  .submit-page { padding: 12px; }
  .submit-form { grid-template-columns: 1fr; }
  .scan-actions { grid-template-columns: 1fr; }
  .submit-form :deep(.notes-field), .submit-form :deep([name="merchantName"]),
  .submit-form :deep([name="category"]), .submit-error, .submit-form :deep(button) { grid-column: 1; }
  .photo-picker { height: 200px; }
}
</style>
