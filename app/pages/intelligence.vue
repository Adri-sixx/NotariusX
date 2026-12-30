<script setup lang="ts">
/* eslint-disable better-tailwindcss/no-unknown-classes */
type IntelligenceDatabase = {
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
  currency_code: string | null
  category: string | null
  notes: string | null
  status: string | null
  created_at: string
}

type Metrics = {
  receipt_count: number
  total_amount: number | null
  tax_amount: number | null
  average_amount: number | null
  currency: string | null
  currency_totals: Record<string, number>
  merchant_frequency: Array<{ name: string, count: number, total_amount: number }>
  category_frequency: Array<{ name: string, count: number, total_amount: number }>
  price_series?: Array<{
    period?: string
    date?: string
    label?: string
    total_amount?: number | null
    amount?: number | null
    average_amount?: number | null
    price?: number | null
    receipt_count?: number | null
  }> | null
  period_comparison: {
    available: boolean
    periods: Array<{
      period: string
      total_amount: number
      receipt_count: number
    }>
    latest_period: string | null
    previous_period: string | null
    change_amount: number | null
    change_percent: number | null
  }
}

type AnalysisRow = {
  id: string
  workspace_id: string
  created_by: string
  title: string
  prompt: string
  receipt_ids: string[]
  computed_metrics: Metrics
  ai_insight: string
  created_at: string
}

type InsightBlock = { type: 'paragraph', text: string } | { type: 'list', items: string[] }

const supabase = useSupabaseClient<IntelligenceDatabase>()
const user = useSupabaseUser()
const workspace = ref<{ id: string, business_name: string } | null>(null)
const receipts = ref<ReceiptRow[]>([])
const analyses = ref<AnalysisRow[]>([])
const selectedReceiptIds = ref<string[]>([])
const prompt = ref('')
const previewAnalysis = ref<AnalysisRow | null>(null)
const loading = ref(true)
const analyzing = ref(false)
const pageError = ref('')
const analyzeError = ref('')
const dateFilter = ref('')
const statusFilter = ref('all')
const topbarRef = ref<HTMLElement | null>(null)

useSmartNavbar(topbarRef)

const categoryChartBars = computed(() => {
  const categories = previewAnalysis.value?.computed_metrics.category_frequency ?? []
  const bars = categories
    .slice()
    .sort((left, right) => right.total_amount - left.total_amount)
    .slice(0, 5)
  const maxAmount = Math.max(...bars.map(bar => bar.total_amount), 1)

  return bars.map(bar => ({
    name: bar.name,
    count: bar.count,
    amount: bar.total_amount,
    width: `${Math.max((bar.total_amount / maxAmount) * 100, 4)}%`
  }))
})

const quickPrompts = [
  'Total pengeluaran',
  'Item/merchant paling sering',
  'Bandingkan pengeluaran',
  'Rekomendasi efisiensi'
]

const filteredReceipts = computed(() => receipts.value.filter((receipt) => {
  const dateMatches = !dateFilter.value
    || receipt.transaction_date?.slice(0, 10) === dateFilter.value
  const status = receipt.status?.toLowerCase() || 'pending'
  const statusMatches = statusFilter.value === 'all'
    || status === statusFilter.value

  return dateMatches && statusMatches
}))

const previewReceipts = computed(() => {
  if (!previewAnalysis.value) {
    return []
  }

  return previewAnalysis.value.receipt_ids
    .map(id => receipts.value.find(receipt => receipt.id === id))
    .filter((receipt): receipt is ReceiptRow => Boolean(receipt))
})

useSeoMeta({
  title: 'AI Purchase Intelligence | NotariusX',
  description: 'Analyze purchase patterns across receipts in your workspace.'
})

function receiptStatus(receipt: ReceiptRow) {
  const status = receipt.status?.toLowerCase()
  return status === 'approved' || status === 'rejected' ? status : 'pending'
}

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
  const rawCurrency = receipt.currency_code?.toUpperCase() || 'USD'
  const currency = /^[A-Z]{3}$/.test(rawCurrency) ? rawCurrency : 'USD'

  return Number.isFinite(amount)
    ? new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency,
        currencyDisplay: 'code',
        maximumFractionDigits: 2
      }).format(amount)
    : '—'
}

function formatMetricAmount(amount: number | null, currency: string | null) {
  if (amount === null) {
    return 'Mixed currencies'
  }

  const safeCurrency = currency && /^[A-Z]{3}$/.test(currency)
    ? currency
    : 'USD'

  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: safeCurrency,
    currencyDisplay: 'code',
    maximumFractionDigits: 2
  }).format(amount)
}

function formatAiInsight(value: string): InsightBlock[] {
  const blocks: InsightBlock[] = []
  let listItems: string[] = []

  const flushList = () => {
    if (listItems.length > 0) {
      blocks.push({ type: 'list', items: listItems })
      listItems = []
    }
  }

  for (const rawLine of value.split(/\r?\n/)) {
    const normalizedLine = rawLine.trim().replace(/^#{1,6}\s*/, '')
    const bulletMatch = normalizedLine.match(/^[-*•]\s+(.+)$/)
    const cleanedLine = normalizedLine.replace(/\*/g, '').trim()

    if (!cleanedLine) {
      flushList()
      continue
    }

    if (bulletMatch) {
      listItems.push(bulletMatch[1]!.replace(/\*/g, '').trim())
      continue
    }

    flushList()
    blocks.push({ type: 'paragraph', text: cleanedLine })
  }

  flushList()
  return blocks
}

const previewInsightBlocks = computed(() =>
  previewAnalysis.value
    ? formatAiInsight(previewAnalysis.value.ai_insight)
    : []
)

type PriceChartPoint = {
  period: string
  totalAmount: number
  averageAmount: number
}

const prefersReducedMotion = ref(true)
const chartHeight = ref(220)

const priceChartPoints = computed<PriceChartPoint[]>(() => {
  if (!previewAnalysis.value) {
    return []
  }

  const metrics = previewAnalysis.value.computed_metrics
  const directSeries = metrics.price_series
  const periodSeries = directSeries?.length
    ? directSeries
    : metrics.period_comparison.periods

  if (!Array.isArray(periodSeries) || periodSeries.length < 2) {
    return []
  }

  return periodSeries
    .map((point) => {
      const period = 'period' in point
        ? point.period
        : ('date' in point ? point.date : ('label' in point ? point.label : null))
      const totalAmount = 'total_amount' in point
        ? (point.total_amount ?? ('amount' in point ? point.amount : null))
        : ('amount' in point ? point.amount : null)
      const receiptCount = 'receipt_count' in point ? point.receipt_count : null
      const averageAmount = 'average_amount' in point
        ? point.average_amount
        : ('price' in point
            ? point.price
            : (totalAmount !== null && totalAmount !== undefined && receiptCount
                ? totalAmount / receiptCount
                : null))

      if (!period || totalAmount === null || totalAmount === undefined || !Number.isFinite(totalAmount)
        || averageAmount === null || averageAmount === undefined || !Number.isFinite(averageAmount)) {
        return null
      }

      return {
        period,
        totalAmount,
        averageAmount
      }
    })
    .filter((point): point is PriceChartPoint => point !== null)
})

const priceChartCurrency = computed(() => {
  const currency = previewAnalysis.value?.computed_metrics.currency
  return currency && /^[A-Z]{3}$/.test(currency) ? currency : null
})

const canRenderPriceChart = computed(() =>
  Boolean(
    previewAnalysis.value?.computed_metrics.period_comparison.available
    && priceChartCurrency.value
    && priceChartPoints.value.length >= 2
  )
)

const priceChartData = computed(() =>
  priceChartPoints.value.map(point => ({
    period: formatChartPeriod(point.period),
    totalAmount: point.totalAmount,
    averageAmount: point.averageAmount
  }))
)

const priceChartCategories = {
  totalAmount: { name: 'Total amount', color: '#789bf1' },
  averageAmount: { name: 'Average amount', color: '#75edae' }
}

const priceChartDuration = computed(() => prefersReducedMotion.value ? 0 : 700)

function formatChartPeriod(value: string) {
  if (/^\d{4}-\d{2}$/.test(value)) {
    const [year, month] = value.split('-')
    const date = new Date(Number(year), Number(month) - 1, 1)
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      year: '2-digit'
    }).format(date)
  }

  return value
}

function formatChartAmount(amount: number) {
  return formatMetricAmount(amount, priceChartCurrency.value)
}

function updateChartHeight() {
  chartHeight.value = window.innerWidth < 640
    ? 220
    : window.innerWidth < 1024
      ? 260
      : 300
}

function setQuickPrompt(value: string) {
  prompt.value = value
}

async function loadIntelligence() {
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
      return
    }

    const { data: receiptData, error: receiptError } = await supabase
      .from('receipts')
      .select('*')
      .eq('workspace_id', workspaceData.id)
      .order('transaction_date', { ascending: false })

    if (receiptError) {
      throw receiptError
    }

    receipts.value = receiptData ?? []

    const response = await $fetch<{ analyses: AnalysisRow[] }>(
      '/api/intelligence/history',
      { query: { workspace_id: workspaceData.id } }
    )
    analyses.value = response.analyses
  } catch (error) {
    pageError.value = error instanceof Error
      ? error.message
      : 'Unable to load purchase intelligence.'
  } finally {
    loading.value = false
  }
}

async function analyzePurchases() {
  if (!workspace.value || selectedReceiptIds.value.length === 0 || !prompt.value.trim()) {
    analyzeError.value = 'Select at least one receipt and enter a question.'
    return
  }

  analyzing.value = true
  analyzeError.value = ''

  try {
    const response = await $fetch<{ analysis: AnalysisRow }>(
      '/api/intelligence/analyze',
      {
        method: 'POST',
        body: {
          workspace_id: workspace.value.id,
          receipt_ids: selectedReceiptIds.value,
          prompt: prompt.value.trim()
        }
      }
    )

    previewAnalysis.value = response.analysis
    analyses.value = [
      response.analysis,
      ...analyses.value.filter(item => item.id !== response.analysis.id)
    ]
  } catch (error) {
    analyzeError.value = error instanceof Error
      ? error.message
      : 'Purchase analysis failed.'
  } finally {
    analyzing.value = false
  }
}

function previewHistory(analysis: AnalysisRow) {
  previewAnalysis.value = analysis
  analyzeError.value = ''
}

async function signOut() {
  await supabase.auth.signOut()
  await navigateTo('/login')
}

onMounted(() => {
  void loadIntelligence()

  const motionMedia = window.matchMedia('(prefers-reduced-motion: reduce)')
  const onMotionChange = (event: MediaQueryListEvent) => {
    prefersReducedMotion.value = event.matches
  }
  prefersReducedMotion.value = motionMedia.matches
  motionMedia.addEventListener('change', onMotionChange)

  updateChartHeight()
  window.addEventListener('resize', updateChartHeight)

  onBeforeUnmount(() => {
    motionMedia.removeEventListener('change', onMotionChange)
    window.removeEventListener('resize', updateChartHeight)
  })
})
</script>

<template>
  <main class="intelligence-page">
    <header
      ref="topbarRef"
      class="topbar"
    >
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
          class="nav-link"
        >
          History
        </NuxtLink>
        <NuxtLink
          to="/intelligence"
          class="nav-link nav-link-active"
        >
          AI Intelligence
        </NuxtLink>
        <UButton
          color="neutral"
          variant="outline"
          class="logout-button"
          @click="signOut"
        >
          Sign out
          <template #trailing>
            <UIcon name="i-lucide-log-out" />
          </template>
        </UButton>
      </div>
    </header>

    <div class="page-content">
      <section class="heading">
        <div>
          <p class="eyebrow">
            WORKSPACE / AI PURCHASE INTELLIGENCE
          </p>
          <h1>Understand every purchase<span>.</span></h1>
        </div>
        <p>
          Combine receipts, calculate server-side metrics, and ask AI for
          concise patterns and efficiency recommendations.
        </p>
      </section>

      <p
        v-if="pageError"
        class="page-error"
        role="alert"
      >
        {{ pageError }}
      </p>

      <div
        v-if="loading"
        class="loading"
      >
        Loading workspace receipts...
      </div>

      <div
        v-else
        class="intelligence-grid"
      >
        <section class="panel receipt-panel">
          <div class="panel-heading">
            <div>
              <p class="panel-kicker">
                DATA SOURCE
              </p>
              <h2>Select receipts</h2>
            </div>
            <span>{{ selectedReceiptIds.length }} selected</span>
          </div>

          <div class="filters">
            <label>
              <span>Date</span>
              <input
                v-model="dateFilter"
                type="date"
              >
            </label>
            <label>
              <span>Status</span>
              <select v-model="statusFilter">
                <option value="all">
                  All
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
            </label>
          </div>

          <div class="receipt-list">
            <label
              v-for="receipt in filteredReceipts"
              :key="receipt.id"
              class="receipt-option"
            >
              <input
                v-model="selectedReceiptIds"
                type="checkbox"
                :value="receipt.id"
              >
              <span class="receipt-copy">
                <strong>{{ receipt.merchant_name }}</strong>
                <small>
                  {{ formatDate(receipt.transaction_date) }} ·
                  {{ receipt.category || 'Uncategorized' }}
                </small>
              </span>
              <span class="receipt-amount">{{ formatAmount(receipt) }}</span>
              <span class="status">{{ receiptStatus(receipt) }}</span>
            </label>
            <p
              v-if="filteredReceipts.length === 0"
              class="empty"
            >
              No receipts match these filters.
            </p>
          </div>
        </section>

        <section class="panel prompt-panel">
          <p class="panel-kicker">
            QUESTION
          </p>
          <h2>Ask about the selected purchases</h2>
          <textarea
            v-model="prompt"
            rows="5"
            maxlength="2000"
            placeholder="Example: Which merchant and category drive the highest spend?"
          />
          <div class="quick-prompts">
            <button
              v-for="quickPrompt in quickPrompts"
              :key="quickPrompt"
              type="button"
              @click="setQuickPrompt(quickPrompt)"
            >
              {{ quickPrompt }}
            </button>
          </div>
          <p
            v-if="analyzeError"
            class="analyze-error"
            role="alert"
          >
            {{ analyzeError }}
          </p>
          <UButton
            color="primary"
            size="lg"
            :loading="analyzing"
            :disabled="analyzing"
            @click="analyzePurchases"
          >
            Analyze with AI
            <template #trailing>
              <UIcon name="i-lucide-sparkles" />
            </template>
          </UButton>
        </section>

        <section class="panel preview-panel">
          <div class="panel-heading">
            <div>
              <p class="panel-kicker">
                PREVIEW
              </p>
              <h2>Analysis result</h2>
            </div>
            <span v-if="previewAnalysis">
              {{ formatDate(previewAnalysis.created_at) }}
            </span>
          </div>

          <div
            v-if="!previewAnalysis"
            class="preview-empty"
          >
            Select receipts and run an analysis to see the preview.
          </div>

          <template v-else>
            <section
              class="price-chart"
              aria-label="Price comparison chart"
            >
              <div class="price-chart-heading">
                <h3>Period comparison</h3>
                <span v-if="priceChartCurrency">
                  {{ priceChartCurrency }}
                </span>
              </div>

              <LineChart
                v-if="canRenderPriceChart"
                :data="priceChartData"
                index="period"
                :height="chartHeight"
                :initial-width="640"
                :categories="priceChartCategories"
                :curve-type="CurveType.Linear"
                :legend-position="LegendPosition.TopRight"
                :hide-legend="false"
                :y-grid-line="true"
                :x-num-ticks="4"
                :y-num-ticks="4"
                :y-formatter="formatChartAmount"
                :duration="priceChartDuration"
              />
              <div
                v-else
                class="price-chart-empty"
                role="status"
              >
                <template v-if="!priceChartCurrency">
                  Price comparison is unavailable because the receipts use mixed or missing currencies.
                </template>
                <template v-else>
                  At least 2 comparable periods are required to display a price trend.
                </template>
              </div>
            </section>

            <div class="metrics-grid">
              <article>
                <span>Total amount</span>
                <strong>
                  {{ formatMetricAmount(
                    previewAnalysis.computed_metrics.total_amount,
                    previewAnalysis.computed_metrics.currency
                  ) }}
                </strong>
              </article>
              <article>
                <span>Average</span>
                <strong>
                  {{ formatMetricAmount(
                    previewAnalysis.computed_metrics.average_amount,
                    previewAnalysis.computed_metrics.currency
                  ) }}
                </strong>
              </article>
              <article>
                <span>Tax</span>
                <strong>
                  {{ formatMetricAmount(
                    previewAnalysis.computed_metrics.tax_amount,
                    previewAnalysis.computed_metrics.currency
                  ) }}
                </strong>
              </article>
              <article>
                <span>Receipts</span>
                <strong>{{ previewAnalysis.computed_metrics.receipt_count }}</strong>
              </article>
            </div>

            <section
              v-if="categoryChartBars.length"
              class="category-chart"
              aria-label="Top spending categories"
            >
              <h3>Top categories</h3>
              <div
                v-for="bar in categoryChartBars"
                :key="bar.name"
                class="category-bar"
              >
                <div class="category-bar-label">
                  <span>{{ bar.name }}</span>
                  <strong>
                    {{ formatMetricAmount(
                      bar.amount,
                      previewAnalysis.computed_metrics.currency
                    ) }}
                  </strong>
                </div>
                <div
                  class="category-bar-track"
                  role="img"
                  :aria-label="`${bar.name}: ${bar.count} receipts, ${formatMetricAmount(bar.amount, previewAnalysis.computed_metrics.currency)}`"
                >
                  <span :style="{ width: bar.width }" />
                </div>
              </div>
            </section>

            <div class="insight">
              <h3>AI insight</h3>
              <template
                v-for="(block, index) in previewInsightBlocks"
                :key="index"
              >
                <p v-if="block.type === 'paragraph'">
                  {{ block.text }}
                </p>
                <ul v-else>
                  <li
                    v-for="(item, itemIndex) in block.items"
                    :key="itemIndex"
                  >
                    {{ item }}
                  </li>
                </ul>
              </template>
            </div>

            <div class="analyzed-receipts">
              <h3>Analyzed receipts</h3>
              <ul>
                <li
                  v-for="receipt in previewReceipts"
                  :key="receipt.id"
                >
                  <span>{{ receipt.merchant_name }}</span>
                  <strong>{{ formatAmount(receipt) }}</strong>
                </li>
              </ul>
            </div>
          </template>
        </section>

        <aside class="panel history-panel">
          <p class="panel-kicker">
            SAVED
          </p>
          <h2>Analysis history</h2>
          <button
            v-for="analysis in analyses"
            :key="analysis.id"
            type="button"
            class="history-item"
            @click="previewHistory(analysis)"
          >
            <strong>{{ analysis.title }}</strong>
            <span>
              {{ formatDate(analysis.created_at) }} ·
              {{ analysis.receipt_ids.length }} receipts
            </span>
          </button>
          <p
            v-if="analyses.length === 0"
            class="empty"
          >
            No saved analyses yet.
          </p>
        </aside>
      </div>
    </div>
  </main>
</template>

<style scoped>
.intelligence-page {
  min-height: 100vh;
  background: #080a0f;
  color: #f5f7fb;
  font-family: Inter, "Helvetica Neue", Arial, sans-serif;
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

.brand {
  display: flex;
  align-items: center;
  gap: 11px;
  color: #f5f7fb;
  text-decoration: none;
  font-size: 13px;
  font-weight: 800;
  letter-spacing: -0.04em;
}

.brand-mark {
  width: 30px;
  height: 30px;
  display: grid;
  place-items: center;
  border: 1px solid rgba(255, 255, 255, 0.2);
  background: #10131b;
  color: #dce8ff;
  font-size: 14px;
}

.brand-accent {
  color: #789bf1;
}

.topbar-right {
  display: flex;
  align-items: center;
  gap: 22px;
}

.user-email,
.nav-link {
  color: #9aa3b2;
  font-size: 12px;
  text-decoration: none;
}

.nav-link {
  color: #aab1bf;
  font-size: 10px;
  font-weight: 650;
  letter-spacing: 0;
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

.nav-link-active,
.nav-link:hover {
  color: #f5f7fb;
}

.page-content {
  width: min(1440px, 100%);
  margin: 0 auto;
  padding: 48px;
}

@media (max-width: 480px) {
  .topbar {
    min-height: 66px;
    padding: 0 18px;
  }

  .topbar-right {
    gap: 10px;
  }

  .user-email {
    display: none;
  }

  .page-content {
    padding: 38px 18px;
  }
}

.heading {
  display: flex;
  align-items: end;
  justify-content: space-between;
  gap: 32px;
  margin-bottom: 36px;
}

.heading h1 {
  margin: 8px 0 0;
  font-size: clamp(36px, 5vw, 64px);
  letter-spacing: -0.06em;
}

.heading h1 span {
  color: #789bf1;
}

.heading > p {
  max-width: 460px;
  margin: 0;
  color: #9aa3b2;
  line-height: 1.6;
}

.eyebrow,
.panel-kicker {
  margin: 0;
  color: #789bf1;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.16em;
}

.intelligence-grid {
  display: grid;
  grid-template-columns: minmax(320px, 1fr) minmax(320px, 1fr);
  gap: 16px;
}

.panel {
  padding: 24px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: #10131b;
}

.panel-heading {
  display: flex;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 20px;
}

.panel h2 {
  margin: 6px 0 0;
  font-size: 22px;
}

.panel-heading > span {
  color: #9aa3b2;
  font-size: 11px;
}

.filters {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
  margin-bottom: 16px;
}

.filters label {
  display: grid;
  gap: 6px;
  color: #9aa3b2;
  font-size: 11px;
}

.filters input,
.filters select,
.prompt-panel textarea {
  width: 100%;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: #080a0f;
  color: #f5f7fb;
  font: inherit;
}

.filters input,
.filters select {
  min-height: 40px;
  padding: 0 10px;
}

.receipt-list {
  max-height: 390px;
  overflow: auto;
}

.receipt-option {
  display: grid;
  grid-template-columns: auto 1fr auto;
  align-items: center;
  gap: 12px;
  padding: 14px 0;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  cursor: pointer;
}

.receipt-copy {
  display: grid;
  gap: 4px;
}

.receipt-copy strong,
.receipt-amount {
  font-size: 12px;
}

.receipt-copy small,
.status {
  color: #9aa3b2;
  font-size: 10px;
}

.status {
  grid-column: 3;
  text-transform: uppercase;
}

.prompt-panel textarea {
  min-height: 140px;
  margin: 18px 0 12px;
  padding: 14px;
  resize: vertical;
  line-height: 1.6;
}

.quick-prompts {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 18px;
}

.quick-prompts button,
.history-item {
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: transparent;
  color: #c5cbd5;
  font: inherit;
  cursor: pointer;
}

.quick-prompts button {
  padding: 8px 10px;
  font-size: 10px;
}

.quick-prompts button:hover,
.history-item:hover {
  border-color: #789bf1;
  color: #f5f7fb;
}

.preview-panel {
  grid-column: 1;
}

.history-panel {
  grid-column: 2;
  grid-row: 2;
}

.metrics-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 8px;
  margin-bottom: 20px;
}

.price-chart {
  margin-bottom: 20px;
  padding: 16px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.025);
}

.price-chart-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 8px;
}

.price-chart-heading h3 {
  margin: 0;
  color: #f5f7fb;
  font-size: 12px;
}

.price-chart-heading span {
  color: #9aa3b2;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.08em;
}

.price-chart-empty {
  display: grid;
  min-height: 220px;
  place-items: center;
  border: 1px dashed rgba(255, 255, 255, 0.12);
  color: #9aa3b2;
  font-size: 11px;
  text-align: center;
}

.metrics-grid article {
  display: grid;
  gap: 8px;
  padding: 14px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: #080a0f;
}

.metrics-grid span,
.insight h3,
.analyzed-receipts h3 {
  color: #9aa3b2;
  font-size: 10px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.08em;
}

.metrics-grid strong {
  font-size: 16px;
}

.category-chart {
  display: grid;
  gap: 12px;
  margin-top: 18px;
  padding: 16px;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.025);
}

.category-chart h3 {
  margin: 0 0 2px;
  font-size: 12px;
}

.category-bar {
  display: grid;
  gap: 7px;
}

.category-bar-label {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  color: #aeb5c2;
  font-size: 11px;
}

.category-bar-label strong {
  color: #dfe7f7;
  font-size: 11px;
}

.category-bar-track {
  height: 7px;
  overflow: hidden;
  background: rgba(255, 255, 255, 0.08);
}

.category-bar-track span {
  display: block;
  height: 100%;
  background: #789bf1;
}

.insight,
.analyzed-receipts {
  padding-top: 16px;
  border-top: 1px solid rgba(255, 255, 255, 0.1);
}

.insight p {
  white-space: pre-wrap;
  color: #c5cbd5;
  line-height: 1.7;
}

.insight ul {
  margin: 8px 0 16px;
  padding-left: 20px;
  color: #c5cbd5;
  line-height: 1.7;
}

.analyzed-receipts ul {
  padding: 0;
  list-style: none;
}

.analyzed-receipts li {
  display: flex;
  justify-content: space-between;
  padding: 9px 0;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  font-size: 12px;
}

.history-item {
  width: 100%;
  display: grid;
  gap: 6px;
  margin-top: 10px;
  padding: 14px;
  text-align: left;
}

.history-item strong {
  color: #f5f7fb;
  font-size: 12px;
}

.history-item span,
.empty,
.preview-empty,
.loading,
.page-error,
.analyze-error {
  color: #9aa3b2;
  font-size: 11px;
}

.preview-empty {
  padding: 42px 0;
  text-align: center;
}

.page-error,
.analyze-error {
  color: #ef9a9a;
}

@media (max-width: 900px) {
  .topbar,
  .page-content {
    padding-left: 20px;
    padding-right: 20px;
  }

  .heading {
    display: grid;
  }

  .intelligence-grid {
    grid-template-columns: 1fr;
  }

  .preview-panel,
  .history-panel {
    grid-column: 1;
    grid-row: auto;
  }

  .metrics-grid {
    grid-template-columns: repeat(2, 1fr);
  }

  .topbar-right {
    gap: 10px;
  }

  .user-email {
    display: none;
  }
}
</style>
