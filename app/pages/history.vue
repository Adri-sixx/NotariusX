<script setup lang="ts">
/* eslint-disable better-tailwindcss/no-unknown-classes */
type HistoryDatabase = {
  public: {
    Tables: {
      workspaces: {
        Row: { id: string, owner_id: string, business_name: string }
        Insert: Record<string, never>
        Update: Record<string, never>
        Relationships: []
      }
      receipts: {
        Row: ReceiptRow
        Insert: Record<string, never>
        Update: Record<string, never>
        Relationships: []
      }
    }
    Views: Record<string, never>
    Functions: Record<string, never>
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}

type ReceiptRow = {
  id: string
  workspace_id: string
  merchant_name: string
  receipt_number: string | null
  transaction_date: string
  transaction_time: string | null
  total_amount: number | string
  tax_amount: number | string | null
  tax_or_service: number | string | null
  currency_code: string | null
  category: string | null
  notes: string | null
  drive_file_url: string | null
  status: string | null
  created_at: string
}

type ReceiptPatchResponse = {
  receipt: ReceiptRow
}

type ReceiptSyncResponse = {
  synced: boolean
}

const supabase = useSupabaseClient<HistoryDatabase>()
const user = useSupabaseUser()
const workspace = ref<{ id: string, business_name: string } | null>(null)
const receipts = ref<ReceiptRow[]>([])
const loading = ref(true)
const pageError = ref('')
const dateFilter = ref('')
const statusFilter = ref('all')
const selectedReceipt = ref<ReceiptRow | null>(null)
const modalMode = ref<'preview' | 'edit'>('preview')
const saving = ref(false)
const modalError = ref('')
const signingOut = ref(false)
const deletingReceiptId = ref<string | null>(null)
const syncingReceiptId = ref<string | null>(null)
const syncFeedback = ref('')
const syncFeedbackError = ref(false)
const photoUrls = ref<Record<string, string>>({})
const photoLoadError = ref('')
const photoRotation = ref(0)

const historyRoot = ref<HTMLElement | null>(null)
const {
  initScrollReveal,
  refreshScrollTrigger
} = useScrollReveal(historyRoot)

const editForm = reactive({
  merchantName: '',
  receiptNumber: '',
  totalAmount: '',
  taxAmount: '',
  currencyCode: 'USD',
  category: 'Other',
  notes: ''
})

const selectedPhotoUrl = computed(() => {
  if (!selectedReceipt.value) {
    return ''
  }

  return photoUrls.value[selectedReceipt.value.id] ?? ''
})

useHead({
  link: [
    { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
    { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: 'anonymous' },
    {
      rel: 'stylesheet',
      href: 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap'
    }
  ]
})

useSeoMeta({
  title: 'Receipt History | NotariusX',
  description: 'Review and edit recent receipts from your NotariusX workspace.'
})

function jakartaDateKey(value: string) {
  const date = new Date(value)

  if (Number.isNaN(date.getTime())) {
    return ''
  }

  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date)
  const getPart = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find(part => part.type === type)?.value
  const year = getPart('year')
  const month = getPart('month')
  const day = getPart('day')

  return year && month && day ? `${year}-${month}-${day}` : ''
}

function isSameJakartaDay(createdAt: string) {
  return jakartaDateKey(createdAt) === jakartaDateKey(new Date().toISOString())
}

function receiptStatus(receipt: ReceiptRow) {
  const status = receipt.status?.toLowerCase()
  return status === 'approved' || status === 'rejected' ? status : 'pending'
}

function receiptDateKey(receipt: ReceiptRow) {
  return receipt.transaction_date
    ? receipt.transaction_date.slice(0, 10)
    : jakartaDateKey(receipt.created_at)
}

const filteredReceipts = computed(() => receipts.value.filter((receipt) => {
  const matchesDate = !dateFilter.value || receiptDateKey(receipt) === dateFilter.value
  const matchesStatus = statusFilter.value === 'all'
    || receiptStatus(receipt) === statusFilter.value

  return matchesDate && matchesStatus
}))

watch(
  [loading, filteredReceipts],
  async () => {
    await nextTick()
    initScrollReveal()
    await refreshScrollTrigger()
  },
  { deep: true }
)

function formatDate(value: string) {
  const date = value.length === 10
    ? new Date(`${value}T00:00:00Z`)
    : new Date(value)

  if (Number.isNaN(date.getTime())) {
    return 'Unknown date'
  }

  return new Intl.DateTimeFormat('en-US', {
    timeZone: value.length === 10 ? 'UTC' : 'Asia/Jakarta',
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  }).format(date)
}

function formatAmount(receipt: ReceiptRow) {
  const amount = Number(receipt.total_amount)
  const code = receipt.currency_code && /^[A-Z]{3}$/.test(receipt.currency_code)
    ? receipt.currency_code
    : 'USD'

  if (!Number.isFinite(amount)) {
    return '—'
  }

  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: code,
    currencyDisplay: 'code',
    maximumFractionDigits: 2
  }).format(amount)
}

function receiptStoragePath(value: string) {
  if (!/^https?:\/\//i.test(value)) {
    return value
  }

  try {
    const url = new URL(value)
    const match = url.pathname.match(
      /\/storage\/v1\/object\/(?:public|sign)\/receipts\/(.+)$/
    )

    return match?.[1] ? decodeURIComponent(match[1]) : ''
  } catch {
    return ''
  }
}

async function loadHistory() {
  loading.value = true
  pageError.value = ''

  try {
    const { data: sessionData, error: sessionError } = await supabase.auth.getSession()

    if (sessionError) {
      throw sessionError
    }

    const userId = sessionData.session?.user.id

    if (!userId) {
      await navigateTo('/login')
      return
    }

    const { data: workspaceData, error: workspaceError } = await supabase
      .from('workspaces')
      .select('id, owner_id, business_name')
      .eq('owner_id', userId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()

    if (workspaceError) {
      throw workspaceError
    }

    workspace.value = workspaceData

    if (!workspaceData) {
      receipts.value = []
      return
    }

    const { data: receiptData, error: receiptError } = await supabase
      .from('receipts')
      .select('*')
      .eq('workspace_id', workspaceData.id)
      .order('created_at', { ascending: false })

    if (receiptError) {
      throw receiptError
    }

    receipts.value = receiptData ?? []
    photoUrls.value = {}
    photoLoadError.value = ''

    const photoEntries = await Promise.all(receipts.value.map(async (receipt) => {
      const path = receipt.drive_file_url

      if (!path) {
        return null
      }

      const storagePath = receiptStoragePath(path)

      if (!storagePath) {
        return /^https?:\/\//i.test(path)
          ? [receipt.id, path] as const
          : null
      }

      const { data, error } = await supabase.storage
        .from('receipts')
        .createSignedUrl(storagePath, 3600)

      if (error) {
        return { error: error.message }
      }

      return data?.signedUrl
        ? [receipt.id, data.signedUrl] as const
        : null
    }))
    const signedEntries = photoEntries.filter(
      (entry): entry is readonly [string, string] => Array.isArray(entry)
    )

    photoUrls.value = Object.fromEntries(signedEntries)

    if (photoEntries.some(entry => entry && !Array.isArray(entry))) {
      photoLoadError.value = 'Some receipt photos could not be loaded.'
    }
  } catch (error) {
    pageError.value = error instanceof Error
      ? error.message
      : 'Unable to load receipt history.'
  } finally {
    loading.value = false
    await nextTick()
    initScrollReveal()
    await refreshScrollTrigger()
  }
}

async function signOut() {
  signingOut.value = true

  try {
    const { error } = await supabase.auth.signOut()

    if (error) {
      throw error
    }

    await navigateTo('/login')
  } catch (error) {
    pageError.value = error instanceof Error
      ? error.message
      : 'Unable to sign out. Please try again.'
  } finally {
    signingOut.value = false
  }
}

async function deleteReceipt(receipt: ReceiptRow) {
  pageError.value = ''

  if (!workspace.value) {
    pageError.value = 'Unable to delete this receipt because the workspace is missing.'
    return
  }

  deletingReceiptId.value = receipt.id

  try {
    await $fetch(`/api/receipts/${receipt.id}`, {
      method: 'DELETE',
      body: {
        workspace_id: workspace.value.id
      }
    })

    receipts.value = receipts.value.filter(item => item.id !== receipt.id)

    if (selectedReceipt.value?.id === receipt.id) {
      closeModal()
    }
  } catch (error) {
    pageError.value = error instanceof Error
      ? error.message
      : 'Unable to delete this receipt. Please try again.'
  } finally {
    deletingReceiptId.value = null
  }
}

async function syncReceipt(receipt: ReceiptRow) {
  if (!workspace.value) {
    syncFeedback.value = 'Unable to sync because the workspace is missing.'
    syncFeedbackError.value = true
    return
  }

  syncingReceiptId.value = receipt.id
  syncFeedback.value = ''
  syncFeedbackError.value = false

  try {
    const response = await $fetch<ReceiptSyncResponse>('/api/receipts/sync', {
      method: 'POST',
      body: {
        workspace_id: workspace.value.id,
        receipt_id: receipt.id
      }
    })

    if (!response.synced) {
      throw new Error('Google Sheets did not accept this receipt.')
    }

    syncFeedback.value = `${receipt.merchant_name || 'Receipt'} synced to Google Sheets.`
  } catch (error) {
    syncFeedbackError.value = true
    syncFeedback.value = error instanceof Error
      ? error.message
      : 'Unable to sync this receipt to Google Sheets.'
  } finally {
    syncingReceiptId.value = null
  }
}

function openModal(receipt: ReceiptRow, mode: 'preview' | 'edit') {
  selectedReceipt.value = receipt
  modalMode.value = mode
  modalError.value = ''
  photoRotation.value = 0
  editForm.merchantName = receipt.merchant_name
  editForm.receiptNumber = receipt.receipt_number ?? ''
  editForm.totalAmount = String(receipt.total_amount)
  editForm.taxAmount = String(receipt.tax_or_service ?? receipt.tax_amount ?? 0)
  editForm.currencyCode = receipt.currency_code ?? 'USD'
  editForm.category = receipt.category ?? 'Other'
  editForm.notes = receipt.notes ?? ''
}

function closeModal() {
  selectedReceipt.value = null
  modalError.value = ''
  photoRotation.value = 0
}

function normalizeEditAmount(value: unknown, currencyCode: unknown) {
  const compact = String(value ?? '').trim().replace(/\s/g, '')
  if (!compact) {
    return NaN
  }

  let normalized = compact
  if (String(currencyCode ?? '').trim().toUpperCase() === 'IDR') {
    normalized = compact.includes(',')
      ? compact.replace(/\./g, '').replace(',', '.')
      : compact.replace(/\./g, '').replace(/,/g, '')
  }

  return Number(normalized)
}

function rotatePhoto() {
  photoRotation.value = (photoRotation.value + 90) % 360
}

async function saveEdit() {
  if (modalMode.value !== 'edit' || !selectedReceipt.value || !workspace.value) {
    return
  }

  const merchantName = String(editForm.merchantName ?? '').trim()
  const receiptNumber = String(editForm.receiptNumber ?? '').trim()
  const currencyCode = String(editForm.currencyCode ?? '').trim().toUpperCase()
  const category = String(editForm.category ?? '').trim()
  const notes = String(editForm.notes ?? '').trim()
  const totalAmount = normalizeEditAmount(editForm.totalAmount, currencyCode)
  const taxAmount = normalizeEditAmount(editForm.taxAmount || 0, currencyCode)

  if (!merchantName || !category) {
    modalError.value = 'Merchant name and category are required.'
    return
  }

  if (!Number.isFinite(totalAmount) || totalAmount < 0 || !Number.isFinite(taxAmount) || taxAmount < 0) {
    modalError.value = 'Amounts must be valid non-negative numbers.'
    return
  }

  if (!/^[A-Z]{3}$/.test(currencyCode)) {
    modalError.value = 'Currency must be a three-letter code.'
    return
  }

  if (notes.length > 2000) {
    modalError.value = 'Notes must be 2000 characters or fewer.'
    return
  }

  saving.value = true
  modalError.value = ''

  try {
    const response = await $fetch<ReceiptPatchResponse>(
      `/api/receipts/${selectedReceipt.value.id}`,
      {
        method: 'PATCH',
        body: {
          workspace_id: workspace.value.id,
          merchant_name: merchantName,
          receipt_number: receiptNumber || null,
          total_amount: totalAmount,
          tax_amount: taxAmount,
          currency_code: currencyCode,
          category,
          notes: notes || null
        }
      }
    )
    const index = receipts.value.findIndex(receipt => receipt.id === response.receipt.id)

    if (index !== -1) {
      receipts.value[index] = response.receipt
    }

    selectedReceipt.value = response.receipt
    modalMode.value = 'preview'
  } catch (error) {
    modalError.value = error instanceof Error
      ? error.message
      : 'Unable to save this receipt.'
  } finally {
    saving.value = false
  }
}

onMounted(loadHistory)
</script>

<template>
  <main
    ref="historyRoot"
    class="history-page"
  >
    <header class="topbar">
      <NuxtLink
        to="/"
        class="brand"
        aria-label="NotariusX dashboard"
      >
        <span class="brand-mark">N</span>
        <span>Notarius<span class="brand-accent">X</span></span>
      </NuxtLink>
      <div class="topbar-right">
        <span class="user-email">{{ user?.email }}</span>
        <NuxtLink
          to="/history"
          class="history-link history-link-active"
        >
          History
        </NuxtLink>
        <NuxtLink
          to="/intelligence"
          class="history-link"
        >
          AI Intelligence
        </NuxtLink>
        <UButton
          color="neutral"
          variant="outline"
          class="logout-button"
          :loading="signingOut"
          :disabled="signingOut"
          @click="signOut"
        >
          Sign out
          <template #trailing>
            <UIcon name="i-lucide-log-out" />
          </template>
        </UButton>
      </div>
    </header>

    <div class="history-content">
      <section
        class="page-heading"
        data-scroll-reveal
      >
        <div>
          <p class="eyebrow">
            WORKSPACE / HISTORY
          </p>
          <h1>Receipt history<span class="heading-period">.</span></h1>
        </div>
        <p>
          Review uploaded receipts. Same-day edits remain available until the
          Asia/Jakarta calendar day ends.
        </p>
      </section>

      <section
        class="filters"
        data-scroll-reveal
        aria-label="Receipt filters"
      >
        <label>
          <span>Date</span>
          <input
            v-model="dateFilter"
            type="date"
          >
        </label>
        <label>
          <span>Status</span>
          <span class="status-select">
            <select v-model="statusFilter">
              <option value="all">
                All statuses
              </option>
              <option value="pending">
                Pending
              </option>
              <option value="approved">
                Approved
              </option>
              <option value="rejected">
                Rejected
              </option>
            </select>
          </span>
        </label>
      </section>

      <p
        v-if="pageError"
        class="notice notice-error"
        role="alert"
      >
        {{ pageError }}
      </p>
      <p
        v-if="photoLoadError"
        class="notice notice-error"
        role="alert"
      >
        {{ photoLoadError }}
      </p>
      <p
        v-if="syncFeedback"
        :class="['notice', syncFeedbackError ? 'notice-error' : 'notice-success']"
        role="status"
      >
        {{ syncFeedback }}
      </p>

      <section
        v-if="loading"
        class="loading-state"
        role="status"
      >
        Loading receipt history...
      </section>

      <section
        v-else-if="filteredReceipts.length"
        class="receipt-grid"
      >
        <article
          v-for="receipt in filteredReceipts"
          :key="receipt.id"
          class="receipt-card"
          data-scroll-reveal
        >
          <div class="card-topline">
            <span :class="['status', `status-${receiptStatus(receipt)}`]">
              {{ receiptStatus(receipt).toUpperCase() }}
            </span>
            <span>{{ formatDate(receipt.transaction_date || receipt.created_at) }}</span>
          </div>
          <div>
            <p class="card-label">
              MERCHANT
            </p>
            <h2>{{ receipt.merchant_name || 'Unnamed merchant' }}</h2>
          </div>
          <div class="card-bottom">
            <div>
              <p class="card-label">
                TOTAL
              </p>
              <strong>{{ formatAmount(receipt) }}</strong>
            </div>
            <div class="card-actions">
              <UButton
                type="button"
                color="neutral"
                variant="outline"
                class="button button-outline"
                @click="openModal(receipt, 'preview')"
              >
                Preview
              </UButton>
              <UButton
                v-if="isSameJakartaDay(receipt.created_at)"
                type="button"
                color="neutral"
                variant="outline"
                class="button"
                @click="openModal(receipt, 'edit')"
              >
                Edit
              </UButton>
              <UButton
                v-else
                type="button"
                color="neutral"
                variant="outline"
                class="button button-locked"
                disabled
                title="Locked after the same calendar day (Asia/Jakarta)"
                aria-label="Edit locked after the same calendar day"
              >
                Locked
              </UButton>
              <UButton
                type="button"
                color="error"
                variant="outline"
                class="button button-delete"
                :disabled="deletingReceiptId !== null"
                :loading="deletingReceiptId === receipt.id"
                :aria-label="`Delete ${receipt.merchant_name || 'receipt'}`"
                @click="deleteReceipt(receipt)"
              >
                <UIcon name="i-lucide-trash-2" />
                {{ deletingReceiptId === receipt.id ? 'Deleting...' : 'Delete' }}
              </UButton>
              <UButton
                type="button"
                color="neutral"
                variant="outline"
                class="button button-sync"
                :loading="syncingReceiptId === receipt.id"
                :disabled="syncingReceiptId !== null"
                @click="syncReceipt(receipt)"
              >
                <UIcon name="i-lucide-sheet" />
                Sync to Sheets
              </UButton>
            </div>
          </div>
        </article>
      </section>

      <section
        v-else
        class="empty-state"
      >
        <span>—</span>
        <h2>No receipts found.</h2>
        <p>Adjust your filters or upload a receipt from the dashboard.</p>
      </section>
    </div>

    <div
      v-if="selectedReceipt"
      class="modal-backdrop"
      @click.self="closeModal"
    >
      <section
        class="receipt-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="receipt-modal-title"
      >
        <header class="modal-header">
          <div>
            <p class="eyebrow">
              {{ modalMode === 'edit' ? 'EDIT RECEIPT' : 'RECEIPT PREVIEW' }}
            </p>
            <h2 id="receipt-modal-title">
              {{ selectedReceipt.merchant_name }}
            </h2>
          </div>
          <button
            type="button"
            class="close-button"
            aria-label="Close preview"
            @click="closeModal"
          >
            <UIcon name="i-lucide-x" />
          </button>
        </header>

        <div class="modal-layout">
          <div class="photo-pane">
            <img
              v-if="selectedPhotoUrl"
              :src="selectedPhotoUrl"
              :style="{ transform: `rotate(${photoRotation}deg)` }"
              alt="Receipt photo"
            >
            <div
              v-else
              class="photo-placeholder"
            >
              <UIcon name="i-lucide-image" />
              <span>Receipt photo unavailable</span>
            </div>
            <div
              v-if="modalMode === 'preview' && selectedPhotoUrl"
              class="photo-controls"
            >
              <UButton
                type="button"
                color="neutral"
                variant="outline"
                class="photo-control-button"
                @click="rotatePhoto"
              >
                <UIcon name="i-lucide-rotate-cw" />
                Rotate 90°
              </UButton>
              <UButton
                color="neutral"
                variant="outline"
                class="photo-control-button"
                :to="selectedPhotoUrl"
                target="_blank"
                rel="noopener noreferrer"
              >
                <UIcon name="i-lucide-external-link" />
                Open original
              </UButton>
            </div>
          </div>

          <form
            class="receipt-fields"
            @submit.prevent="saveEdit"
          >
            <label>
              <span>Merchant name</span>
              <input
                v-model="editForm.merchantName"
                :readonly="modalMode === 'preview'"
                required
              >
            </label>
            <label>
              <span>Receipt number</span>
              <input
                v-model="editForm.receiptNumber"
                :readonly="modalMode === 'preview'"
              >
            </label>
            <div class="field-row">
              <label>
                <span>Transaction date</span>
                <input
                  :value="selectedReceipt.transaction_date"
                  readonly
                >
              </label>
              <label>
                <span>Transaction time</span>
                <input
                  :value="selectedReceipt.transaction_time || '—'"
                  readonly
                >
              </label>
            </div>
            <div class="field-row">
              <label>
                <span>Currency</span>
                <input
                  v-model="editForm.currencyCode"
                  :readonly="modalMode === 'preview'"
                  maxlength="3"
                  required
                >
              </label>
              <label>
                <span>Total amount</span>
                <input
                  v-model="editForm.totalAmount"
                  type="number"
                  min="0"
                  step="0.01"
                  :readonly="modalMode === 'preview'"
                  required
                >
              </label>
            </div>
            <label>
              <span>Tax or service</span>
              <input
                v-model="editForm.taxAmount"
                type="number"
                min="0"
                step="0.01"
                :readonly="modalMode === 'preview'"
              >
            </label>
            <label>
              <span>Category</span>
              <input
                v-model="editForm.category"
                :readonly="modalMode === 'preview'"
                required
              >
            </label>
            <label>
              <span>Notes</span>
              <textarea
                v-model="editForm.notes"
                :readonly="modalMode === 'preview'"
                rows="3"
                maxlength="2000"
              />
              <small
                v-if="modalMode === 'edit'"
                class="notes-count"
              >
                {{ editForm.notes.length }} / 2000
              </small>
            </label>

            <p
              v-if="modalError"
              class="notice notice-error"
              role="alert"
            >
              {{ modalError }}
            </p>

            <div
              v-if="modalMode === 'edit'"
              class="modal-actions"
            >
              <button
                type="button"
                class="button button-outline"
                @click="modalMode = 'preview'"
              >
                Cancel
              </button>
              <button
                type="submit"
                class="button"
                :disabled="saving"
              >
                {{ saving ? 'Saving...' : 'Confirm and save' }}
              </button>
            </div>
          </form>
        </div>
      </section>
    </div>
  </main>
</template>

<style scoped>
.history-page {
  min-height: 100vh;
  overflow-x: clip;
  background: #080a0f;
  color: #f5f7fb;
  font-family: Inter, "Helvetica Neue", Arial, sans-serif;
  letter-spacing: -0.035em;
}

.topbar {
  position: sticky;
  z-index: 40;
  top: 0;
  display: flex;
  min-height: 76px;
  align-items: center;
  justify-content: space-between;
  padding: 0 clamp(22px, 5.2vw, 82px);
  border-bottom: 1px solid rgba(255, 255, 255, 0.12);
  background: rgba(8, 10, 15, 0.88);
  backdrop-filter: blur(14px);
}

.brand,
.history-link {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  color: #f5f7fb;
  text-decoration: none;
}

.brand {
  gap: 11px;
  font-size: 13px;
  font-weight: 800;
  letter-spacing: -0.04em;
}

.brand-mark {
  display: grid;
  width: 30px;
  height: 30px;
  place-items: center;
  border: 1px solid rgba(255, 255, 255, 0.2);
  background: #10131b;
  color: #dce8ff;
  font-size: 14px;
}

.brand-accent,
.heading-period {
  color: #74a3ff;
}

.topbar-right {
  display: flex;
  align-items: center;
  gap: 22px;
}

.user-email {
  color: #9299a8;
  font-size: 12px;
  letter-spacing: 0;
}

.history-link {
  color: #aab1bf;
  font-size: 10px;
  font-weight: 650;
  letter-spacing: 0;
}

.history-link-active,
.history-link:hover {
  color: #f5f7fb;
}

.logout-button {
  min-height: 36px;
  border-radius: 0;
  border-color: rgba(255, 255, 255, 0.16);
  color: #f5f7fb;
  font-size: 11px;
  font-weight: 650;
  letter-spacing: 0;
}

.history-content {
  width: min(100% - 44px, 1240px);
  margin: 0 auto;
  padding: clamp(42px, 7vw, 88px) 0 28px;
}

.page-heading {
  display: flex;
  align-items: end;
  justify-content: space-between;
  gap: 24px;
  margin-bottom: 44px;
}

.eyebrow,
.card-label {
  margin: 0;
  color: #8caef3;
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.16em;
}

.page-heading h1 {
  margin: 12px 0 0;
  font-size: clamp(42px, 7vw, 76px);
  font-weight: 700;
  line-height: 0.98;
  letter-spacing: -0.085em;
}

.page-heading > p {
  max-width: 430px;
  margin: 0;
  color: #aab1bf;
  font-size: 12px;
  letter-spacing: 0;
  line-height: 1.7;
}

.filters {
  display: flex;
  gap: 14px;
  margin-bottom: 24px;
}

.filters label {
  display: grid;
  gap: 7px;
  color: #9299a8;
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.08em;
}

.filters input,
.filters select {
  min-height: 40px;
  padding: 0 11px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: 0;
  background: #10131b;
  color: #f3f5f9;
  font: inherit;
  font-size: 11px;
  letter-spacing: 0;
}

.status-select {
  position: relative;
  display: block;
}

.status-select::after {
  position: absolute;
  top: 50%;
  left: calc(50% + 40px);
  width: 6px;
  height: 6px;
  border-right: 1px solid #d6dae3;
  border-bottom: 1px solid #d6dae3;
  content: "";
  transform: translateY(-65%) rotate(45deg);
  pointer-events: none;
}

.status-select select {
  width: 100%;
  appearance: none;
  padding: 0 38px;
  text-align: center;
  text-align-last: center;
}

.notice {
  margin: 0 0 20px;
  padding: 12px 14px;
  border-left: 2px solid #ef7070;
  background: rgba(239, 112, 112, 0.08);
  color: #ffc2c2;
  font-size: 11px;
}

.notice-success {
  border-left-color: #69d6a4;
  background: rgba(105, 214, 164, 0.08);
  color: #b7efd5;
}

.loading-state,
.empty-state {
  min-height: 260px;
  display: grid;
  place-items: center;
  align-content: center;
  border: 1px solid rgba(255, 255, 255, 0.09);
  background: #10131b;
  color: #9299a8;
  text-align: center;
}

.empty-state h2 {
  margin: 12px 0 6px;
  color: #f3f5f9;
  font-size: 18px;
}

.empty-state p {
  margin: 0;
  font-size: 11px;
}

.receipt-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
}

.receipt-card {
  display: grid;
  min-height: 235px;
  align-content: space-between;
  gap: 26px;
  padding: clamp(20px, 3vw, 30px);
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: #10131b;
}

.card-topline,
.card-bottom {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.card-topline {
  color: #9299a8;
  font-size: 9px;
  letter-spacing: 0.08em;
}

.status {
  padding: 5px 7px;
  border: 1px solid rgba(255, 255, 255, 0.13);
  color: #d6dae3;
  font-size: 8px;
  font-weight: 700;
}

.status-approved {
  color: #9bd6b4;
}

.status-rejected {
  color: #ef9a9a;
}

.receipt-card h2 {
  margin: 8px 0 0;
  font-size: 24px;
  line-height: 1.1;
  letter-spacing: -0.055em;
}

.card-bottom strong {
  display: block;
  margin-top: 8px;
  font-size: 18px;
}

.card-actions {
  display: flex;
  gap: 8px;
}

.button,
.close-button {
  min-height: 36px;
  padding: 0 13px;
  border: 1px solid rgba(255, 255, 255, 0.16);
  border-radius: 0;
  background: #f5f7fb;
  color: #080a0f;
  font: inherit;
  font-size: 10px;
  font-weight: 650;
  letter-spacing: 0;
  cursor: pointer;
}

.button {
  border-color: rgba(255, 255, 255, 0.22);
  background: transparent;
  color: #d6dae3;
}

.button:hover:not(:disabled),
.button-outline:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.08);
  color: #f5f7fb;
}

.button-outline,
.close-button {
  background: transparent;
  color: #d6dae3;
}

.button-locked {
  border-color: rgba(255, 255, 255, 0.08);
  background: transparent;
  color: #6f7786;
  cursor: not-allowed;
}

.button-delete {
  border-color: rgba(255, 112, 112, 0.34);
  color: #ff8b8b;
}

.button-delete:hover:not(:disabled) {
  border-color: rgba(255, 112, 112, 0.55);
  background: rgba(255, 112, 112, 0.09);
  color: #ffb0b0;
}

.button-delete :deep(svg) {
  margin-right: 5px;
  vertical-align: -2px;
}

.modal-backdrop {
  position: fixed;
  z-index: 50;
  inset: 0;
  display: grid;
  place-items: center;
  padding: 24px;
  background: rgba(0, 0, 0, 0.78);
}

.receipt-modal {
  width: min(980px, 100%);
  max-height: calc(100vh - 48px);
  overflow-y: auto;
  border: 1px solid rgba(255, 255, 255, 0.15);
  background: #10131b;
}

.modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  padding: 24px clamp(20px, 4vw, 36px);
  border-bottom: 1px solid rgba(255, 255, 255, 0.09);
}

.modal-header h2 {
  margin: 7px 0 0;
  font-size: 24px;
  letter-spacing: -0.05em;
}

.close-button {
  display: grid;
  width: 36px;
  padding: 0;
  place-items: center;
}

.modal-layout {
  display: grid;
  grid-template-columns: minmax(260px, 0.85fr) minmax(0, 1.15fr);
  gap: clamp(20px, 4vw, 44px);
  padding: clamp(20px, 4vw, 36px);
}

.photo-pane {
  position: relative;
  display: grid;
  min-height: 460px;
  place-items: center;
  overflow: hidden;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: #080a0f;
}

.photo-pane img {
  width: 100%;
  max-height: 650px;
  object-fit: contain;
  transition: transform 180ms ease;
}

.photo-controls {
  position: absolute;
  right: 12px;
  bottom: 12px;
  display: flex;
  gap: 8px;
}

.photo-control-button {
  min-height: 36px;
  border-radius: 0;
  border-color: rgba(255, 255, 255, 0.16);
  background: rgba(8, 10, 15, 0.92);
  color: #f5f7fb;
  font-size: 10px;
  font-weight: 650;
  letter-spacing: 0;
}

.photo-placeholder {
  display: grid;
  gap: 10px;
  place-items: center;
  color: #727b8c;
  font-size: 10px;
}

.photo-placeholder :deep(svg) {
  font-size: 28px;
}

.receipt-fields {
  display: grid;
  grid-template-columns: 1fr 1fr;
  align-content: start;
  gap: 14px;
}

.receipt-fields label {
  display: grid;
  gap: 7px;
  color: #9299a8;
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.08em;
}

.receipt-fields input,
.receipt-fields textarea {
  width: 100%;
  min-height: 40px;
  padding: 9px 11px;
  border: 1px solid rgba(255, 255, 255, 0.13);
  border-radius: 0;
  background: #080a0f;
  color: #f3f5f9;
  font: inherit;
  font-size: 11px;
  letter-spacing: 0;
}

.receipt-fields textarea {
  min-height: 82px;
  resize: vertical;
}

.notes-count {
  display: block;
  margin-top: 6px;
  color: #9299a8;
  font-size: 10px;
  text-align: right;
  letter-spacing: 0;
}

.receipt-fields input[readonly],
.receipt-fields textarea[readonly] {
  border-color: rgba(255, 255, 255, 0.08);
  color: #c8cdd7;
}

.field-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  grid-column: 1 / -1;
  gap: 14px;
}

.receipt-fields > label:nth-last-child(3),
.receipt-fields > label:last-of-type {
  grid-column: 1 / -1;
}

.modal-actions {
  display: flex;
  grid-column: 1 / -1;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 8px;
}

.modal-actions .button:disabled {
  opacity: 0.55;
  cursor: wait;
}

@media (max-width: 760px) {
  .history-content {
    width: min(100% - 36px, 600px);
  }

  .page-heading {
    align-items: start;
    flex-direction: column;
    gap: 14px;
    margin-bottom: 30px;
  }

  .receipt-grid,
  .modal-layout {
    grid-template-columns: 1fr;
  }

  .photo-pane {
    min-height: 300px;
  }
}

@media (max-width: 480px) {
  .topbar {
    min-height: 66px;
    padding: 0 18px;
  }

  .history-content {
    width: calc(100% - 36px);
    padding-top: 38px;
  }

  .topbar-right {
    gap: 10px;
  }

  .user-email {
    display: none;
  }

  .filters,
  .card-bottom,
  .modal-actions {
    align-items: stretch;
    flex-direction: column;
  }

  .filters label,
  .filters input,
  .filters select,
  .card-actions,
  .card-actions .button,
  .modal-actions .button {
    width: 100%;
  }

  .receipt-fields,
  .field-row {
    grid-template-columns: 1fr;
  }

  .receipt-fields > label,
  .field-row,
  .modal-actions {
    grid-column: 1;
  }

  .modal-backdrop {
    padding: 12px;
  }

  .receipt-modal {
    max-height: calc(100vh - 24px);
  }
}
</style>
