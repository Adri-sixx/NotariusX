<script setup lang="ts">
/* eslint-disable better-tailwindcss/no-unknown-classes */
type SubmitAccess = {
  member: { id: string, name: string }
  workspace: { id: string, business_name: string }
}

type ReceiptExtraction = {
  merchant_name: string
  receipt_number: string
  transaction_date: string
  transaction_time: string
  total_amount: number
  tax_amount: number
  currency_code: string
  tax_or_service: number
  category: string
  notes: string
}

const route = useRoute()
const token = String(route.params.token ?? '')
const access = ref<SubmitAccess | null>(null)
const accessError = ref('')
const loadingAccess = ref(true)
const photoFile = ref<File | null>(null)
const previewUrl = ref('')
const extracting = ref(false)
const submitting = ref(false)
const formError = ref('')
const complete = ref(false)
const zoomOpen = ref(false)

const form = reactive({
  merchantName: '',
  receiptNumber: '',
  transactionDate: '',
  transactionTime: '',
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
})

async function handlePhotoChange(event: Event) {
  const input = event.target
  if (!(input instanceof HTMLInputElement) || !input.files?.[0]) {
    return
  }

  const file = input.files[0]
  const supported = new Set(['image/jpeg', 'image/png', 'image/webp'])
  formError.value = ''

  if (!supported.has(file.type)) {
    formError.value = 'Choose a JPEG, PNG, or WebP image.'
    return
  }
  if (file.size > 20 * 1024 * 1024) {
    formError.value = 'The image exceeds the 20 MB upload limit.'
    return
  }

  if (previewUrl.value) {
    URL.revokeObjectURL(previewUrl.value)
  }
  previewUrl.value = URL.createObjectURL(file)
  photoFile.value = file
  extracting.value = true

  try {
    const body = new FormData()
    body.append('image', file)
    body.append('preview', 'true')
    const response = await $fetch<{ receipt: ReceiptExtraction }>(
      `/api/submit/${encodeURIComponent(token)}/extract`,
      { method: 'POST', body }
    )
    const receipt = response.receipt
    form.merchantName = receipt.merchant_name
    form.receiptNumber = receipt.receipt_number
    form.transactionDate = receipt.transaction_date
    form.transactionTime = receipt.transaction_time
    form.totalAmount = String(receipt.total_amount)
    form.taxOrService = String(receipt.tax_or_service ?? receipt.tax_amount ?? 0)
    form.currencyCode = receipt.currency_code
    form.category = receipt.category
    form.notes = receipt.notes
  } catch (error) {
    formError.value = error instanceof Error
      ? error.message
      : 'Unable to extract this receipt. You can enter the details manually.'
  } finally {
    extracting.value = false
  }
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

      <div v-if="loadingAccess" class="submit-state">
        <UIcon name="i-lucide-loader-circle" class="spin" />
        <p>Validating submit link...</p>
      </div>

      <div v-else-if="accessError" class="submit-state denied" role="alert">
        <UIcon name="i-lucide-shield-x" />
        <h1>Access denied</h1>
        <p>{{ accessError }}</p>
      </div>

      <div v-else-if="complete" class="submit-state complete" role="status">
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
          <label class="photo-input">
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              capture="environment"
              @change="handlePhotoChange"
            >
            <img
              v-if="previewUrl"
              :src="previewUrl"
              alt="Receipt preview"
            >
            <div
              v-else
              class="photo-placeholder"
            >
              <UIcon name="i-lucide-camera" />
              <strong>Take or upload photo</strong>
              <span>JPEG, PNG, or WebP</span>
            </div>
          </label>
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
            v-if="extracting"
            class="extracting"
          >
            <UIcon name="i-lucide-loader-circle" class="spin" />
            Extracting details...
          </div>
        </div>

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

        <UForm :state="form" class="submit-form" @submit="submitReceipt">
          <UFormField label="Merchant" name="merchantName" required>
            <UInput v-model="form.merchantName" required />
          </UFormField>
          <UFormField label="Date" name="transactionDate" required>
            <UInput v-model="form.transactionDate" type="date" required />
          </UFormField>
          <UFormField label="Total" name="totalAmount" required>
            <UInput v-model="form.totalAmount" type="number" min="0" step="0.01" required />
          </UFormField>
          <UFormField label="Tax" name="taxOrService">
            <UInput v-model="form.taxOrService" type="number" min="0" step="0.01" />
          </UFormField>
          <UFormField label="Category" name="category" required>
            <UInput v-model="form.category" required />
          </UFormField>
          <UFormField label="Notes" name="notes" class="notes-field">
            <UTextarea v-model="form.notes" :rows="3" />
          </UFormField>

          <UFormField label="Currency" name="currencyCode" required>
            <UInput v-model="form.currencyCode" maxlength="3" required />
          </UFormField>
          <UFormField label="Receipt number" name="receiptNumber">
            <UInput v-model="form.receiptNumber" />
          </UFormField>
          <UFormField label="Time" name="transactionTime">
            <UInput v-model="form.transactionTime" type="time" />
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
            :disabled="submitting || extracting"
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
.photo-input input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; z-index: 3; }
.photo-input img { width: 100%; height: 100%; object-fit: contain; }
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
.submit-form :deep(.notes-field) { grid-column: 1 / -1; }
.submit-form :deep([name="merchantName"]), .submit-form :deep([name="category"]) { grid-column: 1 / -1; }
.submit-error { grid-column: 1 / -1; color: #ef9a9a; font-size: 12px; }
.submit-form :deep(button) { grid-column: 1 / -1; min-height: 48px; }
.spin { animation: spin 1s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
@media (max-width: 480px) {
  .submit-page { padding: 12px; }
  .submit-form { grid-template-columns: 1fr; }
  .submit-form :deep(.notes-field), .submit-form :deep([name="merchantName"]),
  .submit-form :deep([name="category"]), .submit-error, .submit-form :deep(button) { grid-column: 1; }
  .photo-picker { height: 200px; }
}
</style>
