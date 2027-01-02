<script setup lang="ts">
/* eslint-disable better-tailwindcss/no-unknown-classes */
import { BILLING_PLANS, isBillingPlanTier, type BillingPlanTier } from '../../shared/billing-plans'
import { buildReceiptSavePayload } from '../../shared/receipt-validation'

type MidtransSnapCallbacks = {
  onSuccess?: (result: unknown) => void
  onPending?: (result: unknown) => void
  onError?: (result: unknown) => void
  onClose?: () => void
}

declare global {
  interface Window {
    snap?: {
      pay: (token: string, callbacks?: MidtransSnapCallbacks) => void
    }
  }
}

type DashboardDatabase = {
  public: {
    Tables: {
      workspaces: {
        Row: {
          id: string
          owner_id: string
          business_name: string
          subscription_status: string | null
          plan_tier: string | null
          midtrans_order_id: string | null
          created_at: string
        }
        Insert: {
          id?: string
          owner_id: string
          business_name: string
          subscription_status?: string | null
          plan_tier?: string | null
          midtrans_order_id?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          owner_id?: string
          business_name?: string
          subscription_status?: string | null
          plan_tier?: string | null
          midtrans_order_id?: string | null
          created_at?: string
        }
        Relationships: []
      }
      members: {
        Row: {
          id: string
          workspace_id: string
          name: string
          phone_number: string | null
          role: string
          is_active: boolean
          submit_token: string
          created_at: string
        }
        Insert: {
          id?: string
          workspace_id: string
          name: string
          phone_number: string | null
          role: string
          is_active: boolean
          submit_token: string
          created_at?: string
        }
        Update: {
          id?: string
          workspace_id?: string
          name?: string
          phone_number?: string | null
          role?: string
          is_active?: boolean
          submit_token?: string
          created_at?: string
        }
        Relationships: []
      }
      receipts: {
        Row: Record<string, unknown> & {
          id?: string | number
          workspace_id: string
          created_at?: string
        }
        Insert: Record<string, unknown>
        Update: Record<string, unknown>
        Relationships: []
      }
      usage_logs: {
        Row: Record<string, unknown> & {
          workspace_id: string
          month_year: string
          receipts_processed: number
        }
        Insert: Record<string, unknown>
        Update: Record<string, unknown>
        Relationships: []
      }
    }
    Views: Record<string, never>
    Functions: {
      record_receipt_usage: {
        Args: {
          p_receipt_id: string
          p_workspace_id: string
          p_month_year: string
        }
        Returns: boolean
      }
    }
    Enums: Record<string, never>
    CompositeTypes: Record<string, never>
  }
}

type Workspace = {
  id: string
  business_name: string
  subscription_status: string | null
  plan_tier: string | null
  midtrans_order_id: string | null
}

type Receipt = Record<string, unknown> & {
  id?: string | number
  member_id?: string | null
  submitted_by_member_id?: string | null
  merchant_name?: string
  transaction_date?: string
  total_amount?: number | string
  tax_amount?: number | string | null
  currency_code?: string | null
  category?: string | null
  drive_file_url?: string | null
  status?: string | null
  created_at?: string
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

type TeamMember = {
  id: string
  workspace_id: string
  name: string
  phone_number: string | null
  role: string
  is_active: boolean
  submit_token: string
  created_at: string
}

const supabase = useSupabaseClient<DashboardDatabase>()
const user = useSupabaseUser()
const runtimeConfig = useRuntimeConfig()

const loading = ref(true)
const dashboardRoot = ref<HTMLElement | null>(null)
const topbarRef = ref<HTMLElement | null>(null)
const authSessionReady = ref(false)
const submittingWorkspace = ref(false)
const submittingMember = ref(false)
const signingOut = ref(false)
const workspace = ref<Workspace | null>(null)
const authenticatedUserId = ref<string | null>(null)
const activeMemberCount = ref(0)
const teamMembers = ref<TeamMember[]>([])
const receipts = ref<Receipt[]>([])
const workspaceError = ref('')
const workspaceErrorDetail = ref('')
const dashboardError = ref('')
const memberError = ref('')
const teamActionError = ref('')
const teamActionNotice = ref('')
const memberActionPendingId = ref<string | null>(null)
const memberFormOpen = ref(false)
const receiptFormOpen = ref(false)
const submittingReceipt = ref(false)
const receiptExtracting = ref(false)
const receiptActionPendingId = ref<string | null>(null)
const receiptActionError = ref('')
const receiptFormError = ref('')
const upgradeModalOpen = ref(false)
const selectedPlanTier = ref<BillingPlanTier>('starter')
const startingCheckout = ref(false)
const snapPopupOpen = ref(false)
const checkoutError = ref('')
const checkoutNotice = ref('')
const midtransClientKey = computed(() => runtimeConfig.public.midtransClientKey)
const midtransCheckoutEnabled = ref(false)
const checkingMidtransConfig = ref(false)
const receiptFileInput = ref<HTMLInputElement | null>(null)
const receiptPreviewUrl = ref('')
const receiptPhotoFile = ref<File | null>(null)
const receiptWebcamOpen = ref(false)
const receiptVideoRef = ref<HTMLVideoElement | null>(null)
const receiptCameraStageRef = ref<HTMLElement | null>(null)
const receiptCameraDevices = ref<MediaDeviceInfo[]>([])
const selectedReceiptCameraId = ref('')
const receiptCameraReady = ref(false)
const receiptCameraMessage = ref('')
const receiptCameraCapturePending = ref(false)
let receiptWebcamStream: MediaStream | null = null
const { captureVideoFrame } = useReceiptScanner()

const { refreshScrollReveal } = useScrollReveal(dashboardRoot)
useSmartNavbar(topbarRef)

watch(
  [loading, teamMembers, receipts],
  async () => {
    if (loading.value) {
      return
    }

    await nextTick()
    await refreshScrollReveal()
  },
  { deep: true }
)

const receiptId = ref('')
const openingReceiptFileId = ref<string | null>(null)

const availableBillingPlans = [
  { tier: 'starter', ...BILLING_PLANS.starter },
  { tier: 'pro', ...BILLING_PLANS.pro },
  { tier: 'business', ...BILLING_PLANS.business }
] as const
const selectedBillingPlan = computed(() =>
  availableBillingPlans.find(plan => plan.tier === selectedPlanTier.value) ?? availableBillingPlans[0]
)

function todayDateInput() {
  const today = new Date()
  const year = today.getFullYear()
  const month = String(today.getMonth() + 1).padStart(2, '0')
  const day = String(today.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

const receiptForm = reactive({
  merchantName: '',
  receiptNumber: '',
  transactionDate: todayDateInput(),
  transactionTime: '',
  totalAmount: '',
  taxOrService: '0',
  category: 'Other',
  currencyCode: 'USD',
  notes: ''
})

const workspaceForm = reactive({
  businessName: ''
})

const memberForm = reactive({
  name: '',
  phoneNumber: ''
})

const countryDialingCodes = [
  { country: 'Afghanistan', code: '+93' },
  { country: 'Albania', code: '+355' },
  { country: 'Algeria', code: '+213' },
  { country: 'Andorra', code: '+376' },
  { country: 'Angola', code: '+244' },
  { country: 'Argentina', code: '+54' },
  { country: 'Armenia', code: '+374' },
  { country: 'Australia', code: '+61' },
  { country: 'Austria', code: '+43' },
  { country: 'Azerbaijan', code: '+994' },
  { country: 'Bahrain', code: '+973' },
  { country: 'Bangladesh', code: '+880' },
  { country: 'Belarus', code: '+375' },
  { country: 'Belgium', code: '+32' },
  { country: 'Belize', code: '+501' },
  { country: 'Benin', code: '+229' },
  { country: 'Bhutan', code: '+975' },
  { country: 'Bolivia', code: '+591' },
  { country: 'Bosnia and Herzegovina', code: '+387' },
  { country: 'Botswana', code: '+267' },
  { country: 'Brazil', code: '+55' },
  { country: 'Brunei', code: '+673' },
  { country: 'Bulgaria', code: '+359' },
  { country: 'Cambodia', code: '+855' },
  { country: 'Cameroon', code: '+237' },
  { country: 'Canada', code: '+1' },
  { country: 'Chile', code: '+56' },
  { country: 'China', code: '+86' },
  { country: 'Colombia', code: '+57' },
  { country: 'Costa Rica', code: '+506' },
  { country: 'Croatia', code: '+385' },
  { country: 'Cuba', code: '+53' },
  { country: 'Cyprus', code: '+357' },
  { country: 'Czechia', code: '+420' },
  { country: 'Denmark', code: '+45' },
  { country: 'Dominican Republic', code: '+1' },
  { country: 'Ecuador', code: '+593' },
  { country: 'Egypt', code: '+20' },
  { country: 'El Salvador', code: '+503' },
  { country: 'Estonia', code: '+372' },
  { country: 'Ethiopia', code: '+251' },
  { country: 'Finland', code: '+358' },
  { country: 'France', code: '+33' },
  { country: 'Georgia', code: '+995' },
  { country: 'Germany', code: '+49' },
  { country: 'Ghana', code: '+233' },
  { country: 'Greece', code: '+30' },
  { country: 'Guatemala', code: '+502' },
  { country: 'Honduras', code: '+504' },
  { country: 'Hong Kong', code: '+852' },
  { country: 'Hungary', code: '+36' },
  { country: 'Iceland', code: '+354' },
  { country: 'India', code: '+91' },
  { country: 'Indonesia', code: '+62' },
  { country: 'Iran', code: '+98' },
  { country: 'Iraq', code: '+964' },
  { country: 'Ireland', code: '+353' },
  { country: 'Israel', code: '+972' },
  { country: 'Italy', code: '+39' },
  { country: 'Jamaica', code: '+1' },
  { country: 'Japan', code: '+81' },
  { country: 'Jordan', code: '+962' },
  { country: 'Kazakhstan', code: '+7' },
  { country: 'Kenya', code: '+254' },
  { country: 'Kuwait', code: '+965' },
  { country: 'Kyrgyzstan', code: '+996' },
  { country: 'Laos', code: '+856' },
  { country: 'Latvia', code: '+371' },
  { country: 'Lebanon', code: '+961' },
  { country: 'Lithuania', code: '+370' },
  { country: 'Luxembourg', code: '+352' },
  { country: 'Macau', code: '+853' },
  { country: 'Madagascar', code: '+261' },
  { country: 'Malaysia', code: '+60' },
  { country: 'Maldives', code: '+960' },
  { country: 'Malta', code: '+356' },
  { country: 'Mauritius', code: '+230' },
  { country: 'Mexico', code: '+52' },
  { country: 'Mongolia', code: '+976' },
  { country: 'Morocco', code: '+212' },
  { country: 'Mozambique', code: '+258' },
  { country: 'Myanmar', code: '+95' },
  { country: 'Namibia', code: '+264' },
  { country: 'Nepal', code: '+977' },
  { country: 'Netherlands', code: '+31' },
  { country: 'New Zealand', code: '+64' },
  { country: 'Nicaragua', code: '+505' },
  { country: 'Nigeria', code: '+234' },
  { country: 'North Korea', code: '+850' },
  { country: 'Norway', code: '+47' },
  { country: 'Oman', code: '+968' },
  { country: 'Pakistan', code: '+92' },
  { country: 'Palestine', code: '+970' },
  { country: 'Panama', code: '+507' },
  { country: 'Paraguay', code: '+595' },
  { country: 'Peru', code: '+51' },
  { country: 'Philippines', code: '+63' },
  { country: 'Poland', code: '+48' },
  { country: 'Portugal', code: '+351' },
  { country: 'Qatar', code: '+974' },
  { country: 'Romania', code: '+40' },
  { country: 'Russia', code: '+7' },
  { country: 'Rwanda', code: '+250' },
  { country: 'Saudi Arabia', code: '+966' },
  { country: 'Senegal', code: '+221' },
  { country: 'Serbia', code: '+381' },
  { country: 'Singapore', code: '+65' },
  { country: 'Slovakia', code: '+421' },
  { country: 'Slovenia', code: '+386' },
  { country: 'South Africa', code: '+27' },
  { country: 'South Korea', code: '+82' },
  { country: 'Spain', code: '+34' },
  { country: 'Sri Lanka', code: '+94' },
  { country: 'Sudan', code: '+249' },
  { country: 'Sweden', code: '+46' },
  { country: 'Switzerland', code: '+41' },
  { country: 'Syria', code: '+963' },
  { country: 'Taiwan', code: '+886' },
  { country: 'Tajikistan', code: '+992' },
  { country: 'Tanzania', code: '+255' },
  { country: 'Thailand', code: '+66' },
  { country: 'Tunisia', code: '+216' },
  { country: 'Turkey', code: '+90' },
  { country: 'Uganda', code: '+256' },
  { country: 'Ukraine', code: '+380' },
  { country: 'United Arab Emirates', code: '+971' },
  { country: 'United Kingdom', code: '+44' },
  { country: 'United States', code: '+1' },
  { country: 'Uruguay', code: '+598' },
  { country: 'Uzbekistan', code: '+998' },
  { country: 'Venezuela', code: '+58' },
  { country: 'Vietnam', code: '+84' },
  { country: 'Zambia', code: '+260' },
  { country: 'Zimbabwe', code: '+263' }
]
const memberCountryCode = ref('+1')
const countryCodeMenuOpen = ref(false)
const countryCodeSearchQuery = ref('')
const activeCountryCodeIndex = ref(0)
const countryCodeSearchInput = ref<HTMLInputElement | null>(null)
const filteredCountryDialingCodes = computed(() => {
  const query = countryCodeSearchQuery.value.trim().toLowerCase()
  const digitsQuery = query.replace(/\D/g, '')

  if (!query) {
    return countryDialingCodes
  }

  return countryDialingCodes.filter(({ country, code }) =>
    country.toLowerCase().includes(query)
    || code.includes(query)
    || (digitsQuery.length > 0 && code.replace(/\D/g, '').includes(digitsQuery))
  )
})

function toggleCountryCodeMenu() {
  countryCodeMenuOpen.value = !countryCodeMenuOpen.value
  countryCodeSearchQuery.value = ''
  activeCountryCodeIndex.value = 0

  if (countryCodeMenuOpen.value) {
    void nextTick(() => countryCodeSearchInput.value?.focus())
  }
}

function selectCountryCode(code: string) {
  memberCountryCode.value = code
  countryCodeMenuOpen.value = false
  countryCodeSearchQuery.value = ''
}

function closeCountryCodeMenuOnBlur(event: FocusEvent) {
  const container = event.currentTarget
  const nextTarget = event.relatedTarget

  if (!(container instanceof HTMLElement) || !(nextTarget instanceof Node) || !container.contains(nextTarget)) {
    countryCodeMenuOpen.value = false
    countryCodeSearchQuery.value = ''
  }
}

function handleCountryCodeKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    countryCodeMenuOpen.value = false
    countryCodeSearchQuery.value = ''
    return
  }

  if (!countryCodeMenuOpen.value) {
    return
  }

  if (event.key === 'ArrowDown') {
    event.preventDefault()
    if (filteredCountryDialingCodes.value.length) {
      activeCountryCodeIndex.value = Math.min(activeCountryCodeIndex.value + 1, filteredCountryDialingCodes.value.length - 1)
    }
  } else if (event.key === 'ArrowUp') {
    event.preventDefault()
    activeCountryCodeIndex.value = Math.max(activeCountryCodeIndex.value - 1, 0)
  } else if (event.key === 'Enter') {
    event.preventDefault()
    const activeCountry = filteredCountryDialingCodes.value[activeCountryCodeIndex.value]

    if (activeCountry) {
      selectCountryCode(activeCountry.code)
    }
  }
}

function normalizeMemberPhoneNumber(phoneNumber: string) {
  const trimmedNumber = phoneNumber.trim()
  const phoneDigits = trimmedNumber.replace(/\D/g, '')
  const dialDigits = memberCountryCode.value.replace(/\D/g, '')

  if (trimmedNumber.startsWith('+')) {
    if (phoneDigits.startsWith(dialDigits)) {
      return `${dialDigits}${phoneDigits.slice(dialDigits.length).replace(/^0+/, '')}`
    }

    return phoneDigits
  }

  return `${dialDigits}${phoneDigits.replace(/^0+/, '')}`
}

useHead({
  link: [
    { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
    { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: 'anonymous' },
    {
      rel: 'stylesheet',
      href: 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap'
    }
  ]
})

useSeoMeta({
  title: 'Dashboard | NotariusX',
  description: 'A clear overview of your workspace and business activity.'
})

async function loadWorkspace(userId: string) {
  loading.value = true
  workspaceError.value = ''
  workspaceErrorDetail.value = ''
  dashboardError.value = ''

  try {
    const { data, error } = await supabase
      .from('workspaces')
      .select('id, business_name, subscription_status, plan_tier, midtrans_order_id')
      .eq('owner_id', userId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()

    if (error) {
      throw error
    }

    workspace.value = data

    if (data) {
      await loadWorkspaceActivity(data.id)
    } else {
      activeMemberCount.value = 0
      teamMembers.value = []
      receipts.value = []
    }
  } catch (error) {
    const details = getErrorDetails(error)
    workspaceError.value = 'Unable to load your workspace. Please try again.'
    workspaceErrorDetail.value = details.code
      ? `${details.message} (code: ${details.code})`
      : details.message
    console.error('[Workspace] Failed to load workspace data.', details)
  } finally {
    loading.value = false
  }
}

function getErrorDetails(error: unknown) {
  const errorObject = typeof error === 'object' && error !== null
    ? error as Record<string, unknown>
    : null
  const message = error instanceof Error
    ? error.message
    : typeof errorObject?.message === 'string'
      ? errorObject.message
      : 'An unexpected error occurred.'
  const code = typeof errorObject?.code === 'string'
    ? errorObject.code
    : null
  const details = typeof errorObject?.details === 'string'
    ? errorObject.details
    : null
  const hint = typeof errorObject?.hint === 'string'
    ? errorObject.hint
    : null
  const status = typeof errorObject?.status === 'number'
    ? errorObject.status
    : null

  return { message, code, details, hint, status }
}

function formatStructuredError(error: unknown, action: string) {
  const details = getErrorDetails(error)
  const code = details.code ?? (details.status ? `HTTP_${details.status}` : 'UNKNOWN')
  const messages = [details.message]

  if (details.details && details.details !== details.message) {
    messages.push(details.details)
  }

  if (details.hint) {
    messages.push(details.hint)
  }

  return `${action} [${code}]: ${messages.join(' — ')}`
}

async function loadWorkspaceActivity(workspaceId: string) {
  const [membersResult, receiptsResult] = await Promise.all([
    supabase
      .from('members')
      .select('id, workspace_id, name, phone_number, role, is_active, submit_token, created_at')
      .eq('workspace_id', workspaceId)
      .order('created_at', { ascending: false }),
    supabase
      .from('receipts')
      .select('*')
      .eq('workspace_id', workspaceId)
      .order('created_at', { ascending: false })
  ])

  if (membersResult.error) {
    throw membersResult.error
  }

  if (receiptsResult.error) {
    throw receiptsResult.error
  }

  teamMembers.value = membersResult.data ?? []
  activeMemberCount.value = teamMembers.value.filter(member => member.is_active === true).length
  receipts.value = (receiptsResult.data ?? []) as Receipt[]
}

function formatBillingPrice(amount: number) {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0
  }).format(amount)
}

function openUpgradeModal() {
  checkoutError.value = ''
  checkoutNotice.value = ''
  selectedPlanTier.value = isBillingPlanTier(workspace.value?.plan_tier)
    ? workspace.value.plan_tier
    : 'starter'
  upgradeModalOpen.value = true
  void refreshMidtransConfig()
}

async function refreshMidtransConfig() {
  checkingMidtransConfig.value = true

  try {
    const config = await $fetch<{ enabled: boolean }>('/api/billing/midtrans/config')
    midtransCheckoutEnabled.value = config.enabled
  } catch (error) {
    midtransCheckoutEnabled.value = false
    checkoutError.value = error instanceof Error
      ? error.message
      : 'Unable to verify Midtrans checkout configuration.'
  } finally {
    checkingMidtransConfig.value = false
  }
}

function loadMidtransSnap(scriptUrl: string) {
  if (window.snap) {
    return Promise.resolve()
  }

  if (midtransSnapScriptPromise) {
    return midtransSnapScriptPromise
  }

  const scriptPromise = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = scriptUrl
    script.async = true
    script.setAttribute('data-client-key', midtransClientKey.value)
    script.onload = () => {
      if (window.snap) {
        resolve()
      } else {
        midtransSnapScriptPromise = null
        reject(new Error('Midtrans Snap could not be loaded. Please try again.'))
      }
    }
    script.onerror = () => {
      midtransSnapScriptPromise = null
      reject(new Error('Midtrans Snap could not be loaded. Please try again.'))
    }
    document.head.appendChild(script)
  })

  midtransSnapScriptPromise = scriptPromise
  return scriptPromise
}

let midtransSnapScriptPromise: Promise<void> | null = null

async function refreshWorkspaceAfterCheckout() {
  const userId = user.value?.id ?? authenticatedUserId.value

  if (userId) {
    await loadWorkspace(userId)
  }
}

async function beginPlanCheckout() {
  checkoutError.value = ''
  checkoutNotice.value = ''

  if (!midtransCheckoutEnabled.value || !midtransClientKey.value) {
    checkoutError.value = 'Checkout is unavailable until Midtrans is configured.'
    return
  }

  startingCheckout.value = true

  try {
    const checkout = await $fetch<{
      token: string
      snap_script_url: string
    }>('/api/billing/midtrans/token', {
      method: 'POST',
      body: { plan_tier: selectedPlanTier.value }
    })

    await loadMidtransSnap(checkout.snap_script_url)

    if (!window.snap) {
      throw new Error('Midtrans Snap is not available. Please try again.')
    }

    snapPopupOpen.value = true
    window.snap.pay(checkout.token, {
      onSuccess: async () => {
        snapPopupOpen.value = false
        upgradeModalOpen.value = false
        checkoutNotice.value = 'Payment completed. Refreshing your workspace subscription.'
        await refreshWorkspaceAfterCheckout()
      },
      onPending: async () => {
        snapPopupOpen.value = false
        upgradeModalOpen.value = false
        checkoutNotice.value = 'Payment is pending. Your subscription will update once Midtrans confirms it.'
        await refreshWorkspaceAfterCheckout()
      },
      onError: () => {
        snapPopupOpen.value = false
        checkoutError.value = 'Midtrans checkout did not complete. Please try again.'
      },
      onClose: () => {
        snapPopupOpen.value = false
        if (!checkoutNotice.value) {
          checkoutNotice.value = 'Checkout closed before payment was completed.'
        }
      }
    })
  } catch (error) {
    snapPopupOpen.value = false
    checkoutError.value = error instanceof Error
      ? error.message
      : 'Unable to start checkout. Please try again.'
  } finally {
    startingCheckout.value = false
  }
}

function openReceiptPhotoPicker() {
  receiptFileInput.value?.click()
}

async function openReceiptWebcam() {
  receiptFormError.value = ''
  receiptCameraMessage.value = ''
  receiptCameraReady.value = false

  if (!navigator.mediaDevices?.getUserMedia) {
    receiptCameraMessage.value = 'Live camera is unavailable. Upload a photo instead.'
    receiptFileInput.value?.click()
    return
  }

  try {
    await startReceiptCamera(selectedReceiptCameraId.value)
    await refreshReceiptCameraDevices()
  } catch {
    stopReceiptWebcam()
    receiptFormError.value = 'Camera permission was denied or no camera stream appeared. Upload a photo instead.'
  }
}

async function refreshReceiptCameraDevices() {
  if (!navigator.mediaDevices?.enumerateDevices) {
    return
  }
  receiptCameraDevices.value = (await navigator.mediaDevices.enumerateDevices())
    .filter(device => device.kind === 'videoinput')
}

async function startReceiptCamera(deviceId = '') {
  stopReceiptWebcam()
  receiptCameraReady.value = false
  receiptCameraMessage.value = ''
  const videoConstraints: MediaTrackConstraints = deviceId
    ? { deviceId: { exact: deviceId }, width: { ideal: 1920 }, height: { ideal: 1080 } }
    : { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }

  receiptWebcamStream = await navigator.mediaDevices.getUserMedia({
    video: videoConstraints,
    audio: false
  })
  if (!receiptWebcamStream.getVideoTracks().length) {
    throw new Error('No camera stream appeared.')
  }

  const activeTrack = receiptWebcamStream.getVideoTracks()[0]
  selectedReceiptCameraId.value = activeTrack?.getSettings().deviceId || deviceId
  receiptWebcamOpen.value = true
  await nextTick()

  if (receiptVideoRef.value) {
    receiptVideoRef.value.srcObject = receiptWebcamStream
    await receiptVideoRef.value.play()
  }
}

async function handleReceiptCameraChange(event: Event) {
  const select = event.target
  if (!(select instanceof HTMLSelectElement)) {
    return
  }
  selectedReceiptCameraId.value = select.value
  try {
    await startReceiptCamera(select.value)
  } catch {
    receiptCameraReady.value = false
    receiptCameraMessage.value = 'The selected camera did not start. Choose another camera or upload a photo.'
  }
}

function handleReceiptCameraReady() {
  receiptCameraReady.value = true
  receiptCameraMessage.value = ''
}

function handleReceiptCameraError() {
  receiptCameraReady.value = false
  receiptCameraMessage.value = 'No live video stream appeared. Check the camera source or choose another camera.'
}

function stopReceiptWebcam() {
  receiptWebcamStream?.getTracks().forEach(track => track.stop())
  receiptWebcamStream = null
  receiptCameraReady.value = false
  if (receiptVideoRef.value) {
    receiptVideoRef.value.srcObject = null
  }
  receiptWebcamOpen.value = false
}

watch(receiptWebcamOpen, (open) => {
  if (!open && receiptWebcamStream) {
    receiptWebcamStream.getTracks().forEach(track => track.stop())
    receiptWebcamStream = null
  }
})

async function captureReceiptWebcam() {
  if (receiptCameraCapturePending.value) {
    return
  }

  const video = receiptVideoRef.value
  const stage = receiptCameraStageRef.value
  if (!video || !stage || !receiptWebcamStream) {
    receiptCameraMessage.value = 'No live video stream appeared. Check the camera source or choose another camera.'
    return
  }

  receiptCameraCapturePending.value = true
  try {
    const file = await captureVideoFrame(video, stage)
    stopReceiptWebcam()
    await processReceiptPhoto(file)
  } catch (error) {
    receiptFormError.value = error instanceof Error
      ? error.message
      : 'Unable to capture the receipt. Try uploading a photo.'
  } finally {
    receiptCameraCapturePending.value = false
  }
}

function clearReceiptPreviewUrl() {
  if (receiptPreviewUrl.value) {
    URL.revokeObjectURL(receiptPreviewUrl.value)
    receiptPreviewUrl.value = ''
  }
}

function isExistingStorageError(error: {
  statusCode?: string | number
  message?: string
}) {
  const message = error.message?.toLowerCase() ?? ''

  return error.statusCode === 409
    || error.statusCode === '409'
    || message.includes('already exists')
}

function resetReceiptPreview() {
  clearReceiptPreviewUrl()
  receiptFormOpen.value = false
  receiptFormError.value = ''
  receiptForm.merchantName = ''
  receiptForm.receiptNumber = ''
  receiptForm.transactionDate = todayDateInput()
  receiptForm.transactionTime = ''
  receiptForm.totalAmount = ''
  receiptForm.taxOrService = '0'
  receiptForm.category = 'Other'
  receiptForm.currencyCode = 'USD'
  receiptForm.notes = ''
  receiptPhotoFile.value = null
  receiptId.value = ''

  if (receiptFileInput.value) {
    receiptFileInput.value.value = ''
  }
}

async function handleReceiptPhotoChange(event: Event) {
  const input = event.target

  if (!(input instanceof HTMLInputElement)) {
    return
  }

  const file = input.files?.[0]
  if (!file) {
    return
  }

  await processReceiptPhoto(file)
  input.value = ''
}

async function processReceiptPhoto(file: File) {
  receiptFormError.value = ''
  const supportedTypes = new Set(['image/jpeg', 'image/png', 'image/webp'])

  if (!supportedTypes.has(file.type)) {
    receiptFormError.value = 'Choose a JPEG, PNG, or WebP image.'
    return
  }

  if (file.size > 20 * 1024 * 1024) {
    receiptFormError.value = 'The image exceeds the 20 MB upload limit.'
    return
  }

  clearReceiptPreviewUrl()
  receiptPreviewUrl.value = URL.createObjectURL(file)
  receiptPhotoFile.value = file
  receiptId.value = crypto.randomUUID()
  receiptFormOpen.value = true
  receiptExtracting.value = true

  try {
    const formData = new FormData()
    formData.append('image', file)
    formData.append('preview', 'true')
    const response = await $fetch<{ receipt: ReceiptExtraction }>('/api/receipts/ingest', {
      method: 'POST',
      body: formData
    })
    const receipt = response.receipt

    receiptForm.merchantName = receipt.merchant_name
    receiptForm.receiptNumber = receipt.receipt_number
    receiptForm.transactionDate = receipt.transaction_date
    receiptForm.transactionTime = receipt.transaction_time
    receiptForm.totalAmount = String(receipt.total_amount)
    receiptForm.taxOrService = String(receipt.tax_or_service ?? receipt.tax_amount ?? 0)
    receiptForm.currencyCode = receipt.currency_code
    receiptForm.category = receipt.category
    receiptForm.notes = receipt.notes
  } catch (error) {
    receiptFormError.value = error instanceof Error
      ? error.message
      : 'Unable to extract this receipt. Please try again.'
  } finally {
    receiptExtracting.value = false
  }
}

async function recordReceipt() {
  receiptFormError.value = ''
  receiptActionError.value = ''
  const workspaceId = workspace.value?.id

  if (!workspaceId) {
    receiptFormError.value = 'An active workspace is required to record a receipt.'
    return
  }

  submittingReceipt.value = true
  let receiptInserted = false

  try {
    const payload = buildReceiptSavePayload(receiptForm)
    const monthYear = payload.transaction_date.slice(0, 7)
    const currentReceiptId = receiptId.value || crypto.randomUUID()
    receiptId.value = currentReceiptId
    let receiptPhotoPath: string | null = null

    if (receiptPhotoFile.value) {
      const extension = receiptPhotoFile.value.type === 'image/png'
        ? 'png'
        : receiptPhotoFile.value.type === 'image/webp'
          ? 'webp'
          : 'jpg'
      receiptPhotoPath = `${workspaceId}/receipts/${currentReceiptId}.${extension}`
      const { error: uploadError } = await supabase.storage
        .from('receipts')
        .upload(receiptPhotoPath, receiptPhotoFile.value, {
          cacheControl: '3600',
          upsert: false
        })

      if (uploadError && !isExistingStorageError(uploadError)) {
        throw uploadError
      }
    }

    const { error: insertError } = await supabase
      .from('receipts')
      .insert({
        id: currentReceiptId,
        workspace_id: workspaceId,
        member_id: null,
        ...payload,
        drive_file_url: receiptPhotoPath,
        status: 'pending'
      })

    if (insertError && insertError.code !== '23505') {
      if (receiptPhotoPath) {
        const { error: cleanupError } = await supabase.storage
          .from('receipts')
          .remove([receiptPhotoPath])

        if (cleanupError) {
          throw new Error(
            `${formatStructuredError(insertError, 'Unable to save receipt')}; ${
              formatStructuredError(cleanupError, 'Unable to clean up uploaded photo')
            }`
          )
        }
      }
      throw insertError
    }

    if (insertError) {
      const { data: existingReceipt, error: existingReceiptError } = await supabase
        .from('receipts')
        .select('id')
        .eq('id', currentReceiptId)
        .eq('workspace_id', workspaceId)
        .maybeSingle()

      if (existingReceiptError) {
        throw existingReceiptError
      }

      if (!existingReceipt) {
        throw insertError
      }
    }

    receiptInserted = true

    void $fetch('/api/receipts/sync', {
      method: 'POST',
      body: {
        workspace_id: workspaceId,
        receipt_id: currentReceiptId
      }
    }).catch((error) => {
      console.error('Google Sheets sync request failed.', error)
    })

    const { error: usageUpdateError } = await supabase.rpc(
      'record_receipt_usage',
      {
        p_receipt_id: currentReceiptId,
        p_workspace_id: workspaceId,
        p_month_year: monthYear
      }
    )

    if (usageUpdateError) {
      throw usageUpdateError
    }

    receiptForm.merchantName = ''
    receiptForm.receiptNumber = ''
    receiptForm.transactionDate = todayDateInput()
    receiptForm.transactionTime = ''
    receiptForm.totalAmount = ''
    receiptForm.taxOrService = '0'
    receiptForm.category = 'Other'
    receiptForm.currencyCode = 'USD'
    receiptForm.notes = ''
    receiptPhotoFile.value = null
    receiptId.value = ''
    receiptFormOpen.value = false
    clearReceiptPreviewUrl()

    await loadWorkspaceActivity(workspaceId)
  } catch (error) {
    const message = formatStructuredError(error, 'Unable to save receipt')

    if (receiptInserted) {
      receiptActionError.value = message

      try {
        await loadWorkspaceActivity(workspaceId)
      } catch (refreshError) {
        const refreshMessage = formatStructuredError(
          refreshError,
          'Unable to refresh receipt list'
        )
        receiptActionError.value = `${message} ${refreshMessage}`
      }
    } else {
      receiptFormError.value = message
    }
  } finally {
    submittingReceipt.value = false
  }
}

async function openReceiptFile(receipt: Receipt) {
  if (receipt.id === undefined || receipt.id === null) {
    receiptActionError.value = 'Unable to open this receipt because its ID is missing.'
    return
  }

  const receiptId = String(receipt.id)
  receiptActionError.value = ''
  openingReceiptFileId.value = receiptId
  const fileWindow = window.open('', '_blank')

  if (fileWindow) {
    fileWindow.opener = null
  }

  try {
    if (!fileWindow) {
      throw new Error('Allow pop-ups to open the receipt file.')
    }

    const response = await $fetch<{ signedUrl: string }>(
      `/api/receipts/${receiptId}/file`
    )

    fileWindow.location.href = response.signedUrl
  } catch (error) {
    fileWindow?.close()
    receiptActionError.value = formatStructuredError(
      error,
      'Unable to open receipt file'
    )
  } finally {
    openingReceiptFileId.value = null
  }
}

async function updateReceiptStatus(receipt: Receipt, status: 'approved' | 'rejected') {
  receiptActionError.value = ''
  const workspaceId = workspace.value?.id

  if (!workspaceId || receipt.id === undefined || receipt.id === null) {
    receiptActionError.value = 'Unable to update this receipt because its workspace or ID is missing.'
    return
  }

  const pendingId = `${receipt.id}:${status}`
  receiptActionPendingId.value = pendingId

  try {
    const { error } = await supabase
      .from('receipts')
      .update({ status })
      .eq('id', receipt.id)
      .eq('workspace_id', workspaceId)

    if (error) {
      throw error
    }

    await loadWorkspaceActivity(workspaceId)
  } catch (error) {
    receiptActionError.value = error instanceof Error
      ? error.message
      : 'Unable to update this receipt. Please try again.'
  } finally {
    receiptActionPendingId.value = null
  }
}

async function deleteReceipt(receipt: Receipt) {
  receiptActionError.value = ''
  const workspaceId = workspace.value?.id

  if (!workspaceId || receipt.id === undefined || receipt.id === null) {
    receiptActionError.value = 'Unable to delete this receipt because its workspace or ID is missing.'
    return
  }

  receiptActionPendingId.value = `${receipt.id}:delete`

  try {
    await $fetch(`/api/receipts/${encodeURIComponent(receipt.id)}`, {
      method: 'DELETE',
      body: {
        workspace_id: workspaceId
      }
    })

    await loadWorkspaceActivity(workspaceId)
  } catch (error) {
    receiptActionError.value = error instanceof Error
      ? error.message
      : 'Unable to delete this receipt. Please try again.'
  } finally {
    receiptActionPendingId.value = null
  }
}

watch(
  () => user.value?.id,
  (userId) => {
    if (!authSessionReady.value) {
      return
    }

    if (userId && userId !== authenticatedUserId.value) {
      authenticatedUserId.value = userId
      void loadWorkspace(userId)
    } else if (!userId && authenticatedUserId.value) {
      authenticatedUserId.value = null
      void navigateTo('/login')
    }
  }
)

onMounted(async () => {
  const { data, error } = await supabase.auth.getSession()

  if (error) {
    const details = getErrorDetails(error)
    workspaceError.value = 'Unable to verify your session. Please try again.'
    workspaceErrorDetail.value = details.code
      ? `${details.message} (code: ${details.code})`
      : details.message
    console.error('[Workspace] Failed to restore the Supabase session.', details)
    loading.value = false
    return
  }

  const userId = user.value?.id ?? data.session?.user.id
  authSessionReady.value = true

  if (!userId) {
    loading.value = false
    void navigateTo('/login')
    return
  }

  if (authenticatedUserId.value !== userId) {
    authenticatedUserId.value = userId
    void loadWorkspace(userId)
  }
})

async function createWorkspace() {
  workspaceError.value = ''
  workspaceErrorDetail.value = ''
  const businessName = workspaceForm.businessName.trim()
  const ownerId = user.value?.id ?? authenticatedUserId.value

  if (!businessName || !ownerId) {
    workspaceError.value = 'Enter a business name to continue.'
    return
  }

  submittingWorkspace.value = true

  try {
    const { data, error } = await supabase
      .from('workspaces')
      .insert({
        owner_id: ownerId,
        business_name: businessName
      })
      .select('id, business_name, subscription_status, plan_tier, midtrans_order_id')
      .single()

    if (error) {
      throw error
    }

    workspace.value = data
    workspaceForm.businessName = ''
    await loadWorkspaceActivity(data.id)
  } catch (error) {
    workspaceError.value = error instanceof Error
      ? error.message
      : 'Unable to create your workspace. Please try again.'
  } finally {
    submittingWorkspace.value = false
  }
}

async function createMember() {
  memberError.value = ''

  if (!workspace.value) {
    memberError.value = 'Create a workspace before adding a team member.'
    return
  }

  if (!memberForm.name.trim()) {
    memberError.value = 'A team member name is required.'
    return
  }

  const phoneNumber = normalizeMemberPhoneNumber(memberForm.phoneNumber)
  const dialDigits = memberCountryCode.value.replace(/\D/g, '')

  if (!phoneNumber || phoneNumber === dialDigits) {
    memberError.value = 'A WhatsApp number is required.'
    return
  }

  submittingMember.value = true

  try {
    await $fetch('/api/members', {
      method: 'POST',
      body: {
        workspace_id: workspace.value.id,
        name: memberForm.name.trim(),
        phone_number: phoneNumber,
        role: 'member'
      }
    })

    memberForm.name = ''
    memberForm.phoneNumber = ''
    memberCountryCode.value = '+1'
    memberFormOpen.value = false

    try {
      await loadWorkspaceActivity(workspace.value.id)
    } catch (error) {
      teamActionError.value = error instanceof Error
        ? error.message
        : 'Unable to refresh the team list. Please try again.'
    }
  } catch (error) {
    memberError.value = error instanceof Error
      ? error.message
      : 'Unable to add the team member. Please try again.'
  } finally {
    submittingMember.value = false
  }
}

async function toggleMemberActive(member: TeamMember) {
  if (!workspace.value) {
    return
  }

  memberActionPendingId.value = `${member.id}:toggle`
  teamActionError.value = ''

  try {
    await $fetch(`/api/members/${member.id}`, {
      method: 'PATCH',
      body: {
        workspace_id: workspace.value.id,
        is_active: !member.is_active
      }
    })

    await loadWorkspaceActivity(workspace.value.id)
  } catch (error) {
    teamActionError.value = error instanceof Error
      ? error.message
      : 'Unable to update this team member. Please try again.'
  } finally {
    memberActionPendingId.value = null
  }
}

function submitLink(member: TeamMember) {
  return `${window.location.origin}/submit/${member.submit_token}`
}

async function copySubmitLink(member: TeamMember) {
  teamActionError.value = ''
  teamActionNotice.value = ''

  try {
    await navigator.clipboard.writeText(submitLink(member))
    teamActionNotice.value = `Submit link copied for ${member.name}.`
  } catch {
    teamActionError.value = 'Unable to copy the submit link. Please try again.'
  }
}

async function resetSubmitLink(member: TeamMember) {
  if (!workspace.value) {
    return
  }

  memberActionPendingId.value = `${member.id}:reset`
  teamActionError.value = ''
  teamActionNotice.value = ''

  try {
    await $fetch<{ member: { submit_token: string } }>(`/api/members/${member.id}/reset-link`, {
      method: 'POST',
      body: {
        workspace_id: workspace.value.id
      }
    })
    await loadWorkspaceActivity(workspace.value.id)
    teamActionNotice.value = `Submit link reset for ${member.name}. The old link is no longer valid.`
  } catch (error) {
    teamActionError.value = error instanceof Error
      ? error.message
      : 'Unable to reset the submit link. Please try again.'
  } finally {
    memberActionPendingId.value = null
  }
}

async function deleteMember(memberId: string) {
  if (!workspace.value) {
    return
  }

  memberActionPendingId.value = `${memberId}:delete`
  teamActionError.value = ''

  try {
    await $fetch(`/api/members/${encodeURIComponent(memberId)}`, {
      method: 'DELETE',
      body: {
        workspace_id: workspace.value.id
      }
    })

    await loadWorkspaceActivity(workspace.value.id)
  } catch (error) {
    teamActionError.value = error instanceof Error
      ? error.message
      : 'Unable to delete this team member. Please try again.'
  } finally {
    memberActionPendingId.value = null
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
    dashboardError.value = error instanceof Error
      ? error.message
      : 'Unable to sign out. Please try again.'
  } finally {
    signingOut.value = false
  }
}

function receiptAmount(receipt: Receipt) {
  return formatCurrencyAmount(receipt.total_amount, receipt.currency_code)
}

function formatCurrencyAmount(amount: number | string | null | undefined, currencyCode: string | null | undefined) {
  const numericAmount = Number(amount)

  if (!Number.isFinite(numericAmount)) {
    return '—'
  }

  const safeCurrencyCode = currencyCode && /^[A-Z]{3}$/.test(currencyCode)
    ? currencyCode
    : 'USD'

  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: safeCurrencyCode,
    currencyDisplay: 'code',
    maximumFractionDigits: 2
  }).format(numericAmount)
}

function receiptDate(receipt: Receipt) {
  if (typeof receipt.transaction_date !== 'string') {
    return 'Date unavailable'
  }

  const date = new Date(`${receipt.transaction_date}T00:00:00`)

  if (Number.isNaN(date.getTime())) {
    return 'Date unavailable'
  }

  return new Intl.DateTimeFormat('en-US', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  }).format(date)
}

function receiptMemberName(receipt: Receipt) {
  const submittedById = receipt.submitted_by_member_id ?? receipt.member_id
  if (!submittedById) {
    return 'Recorded by owner'
  }

  return teamMembers.value.find(member => member.id === submittedById)?.name ?? 'Member unavailable'
}

function receiptStatus(receipt: Receipt) {
  const status = receipt.status?.toLowerCase()
  return status === 'approved' || status === 'rejected' ? status : 'pending'
}

function receiptTax(receipt: Receipt) {
  const tax = Number(receipt.tax_amount ?? 0)
  return Number.isFinite(tax) ? tax : 0
}

function statusLabel(status: string | null) {
  if (!status) {
    return 'No active subscription'
  }

  return status.replaceAll('_', ' ')
}

function billingPlanName(tier: string) {
  return isBillingPlanTier(tier) ? BILLING_PLANS[tier].name : 'Workspace'
}

onUnmounted(() => {
  stopReceiptWebcam()
  clearReceiptPreviewUrl()
})
</script>

<template>
  <main
    ref="dashboardRoot"
    class="dashboard"
  >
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
          class="history-link"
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

    <div class="dashboard-content">
      <div class="page-heading">
        <div>
          <p class="eyebrow">
            WORKSPACE / OVERVIEW
          </p>
          <h1>Dashboard<span class="heading-period">.</span></h1>
        </div>
        <p class="heading-date">
          {{ new Intl.DateTimeFormat('en-US', { dateStyle: 'full' }).format(new Date()) }}
        </p>
      </div>

      <p
        v-if="dashboardError"
        class="notice notice-error"
        role="alert"
      >
        {{ dashboardError }}
      </p>

      <p
        v-if="workspaceError"
        class="notice notice-error"
        role="alert"
      >
        {{ workspaceError }}
      </p>

      <p
        v-if="workspaceErrorDetail"
        class="notice notice-error workspace-error-detail"
        role="alert"
      >
        <strong>Details:</strong> {{ workspaceErrorDetail }}
      </p>

      <p
        v-if="checkoutNotice"
        class="notice billing-notice"
        role="status"
      >
        {{ checkoutNotice }}
      </p>

      <div
        v-if="loading"
        class="loading-state"
        role="status"
      >
        <span class="loading-mark" />
        <span>Loading your workspace...</span>
      </div>

      <section
        v-else-if="!workspace"
        class="setup-panel"
        aria-labelledby="setup-title"
      >
        <p class="eyebrow">
          GET STARTED / 01
        </p>
        <h2 id="setup-title">
          Start with<br>your business name.
        </h2>
        <p class="setup-description">
          Create a workspace to bring your team, transactions, and business activity together.
        </p>
        <UForm
          :state="workspaceForm"
          class="setup-form"
          @submit="createWorkspace"
        >
          <UFormField
            label="Business name"
            name="businessName"
            required
          >
            <UInput
              v-model="workspaceForm.businessName"
              placeholder="e.g. Northstar Studio"
              autocomplete="organization"
              required
            />
          </UFormField>
          <UButton
            type="submit"
            color="neutral"
            :loading="submittingWorkspace"
            :disabled="submittingWorkspace"
          >
            Create workspace
            <template #trailing>
              <UIcon name="i-lucide-arrow-up-right" />
            </template>
          </UButton>
        </UForm>
      </section>

      <template v-else>
        <section
          class="overview-grid"
          aria-label="Workspace overview"
        >
          <div
            class="business-panel scroll-reveal"
            data-scroll-reveal
            :class="{ 'is-scroll-visible': !loading }"
          >
            <div class="panel-topline">
              <span class="eyebrow">ACTIVE WORKSPACE</span>
              <span class="workspace-index">01 / NX</span>
            </div>
            <h2>{{ workspace.business_name }}</h2>
            <p class="business-caption">
              Your primary NotariusX workspace
            </p>
            <div class="business-bottom">
              <span class="accent-rule" />
              <span>REGISTERED</span>
            </div>
          </div>

          <div
            class="metric-card subscription-card scroll-reveal"
            data-scroll-reveal
            :class="{ 'is-scroll-visible': !loading }"
          >
            <div class="metric-topline">
              <span class="eyebrow">SUBSCRIPTION</span>
              <UIcon name="i-lucide-arrow-up-right" />
            </div>
            <p class="metric-value metric-status">
              {{ statusLabel(workspace.subscription_status) }}
            </p>
            <p class="metric-caption">
              {{ workspace.plan_tier ? `${billingPlanName(workspace.plan_tier)} plan` : 'Current subscription status' }}
            </p>
            <UButton
              type="button"
              color="neutral"
              variant="outline"
              class="upgrade-plan-button"
              @click="openUpgradeModal"
            >
              {{ workspace.subscription_status === 'active' ? 'Change plan' : 'Upgrade plan' }}
              <template #trailing>
                <UIcon name="i-lucide-arrow-up-right" />
              </template>
            </UButton>
          </div>

          <div
            class="metric-card members-card scroll-reveal"
            data-scroll-reveal
            :class="{ 'is-scroll-visible': !loading }"
          >
            <div class="metric-topline">
              <span class="eyebrow">ACTIVE MEMBERS</span>
              <UIcon name="i-lucide-users-round" />
            </div>
            <p class="metric-value">
              {{ String(activeMemberCount).padStart(2, '0') }}
            </p>
            <p class="metric-caption">
              Active team members
            </p>
          </div>

          <div
            class="action-card scroll-reveal"
            data-scroll-reveal
            :class="{ 'is-scroll-visible': !loading }"
          >
            <p class="eyebrow">
              YOUR TEAM
            </p>
            <h3>Build a stronger<br>team.</h3>
            <div class="team-card-actions">
              <UButton
                color="neutral"
                class="add-member-button"
                @click="memberFormOpen = !memberFormOpen; memberError = ''"
              >
                {{ memberFormOpen ? 'Close form' : 'Add a team member' }}
                <template #trailing>
                  <UIcon :name="memberFormOpen ? 'i-lucide-x' : 'i-lucide-plus'" />
                </template>
              </UButton>
            </div>
          </div>
        </section>

        <div
          v-if="upgradeModalOpen"
          class="billing-modal-backdrop"
          @click.self="upgradeModalOpen = false"
        >
          <section
            class="billing-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="billing-modal-title"
          >
            <header class="billing-modal-header">
              <div>
                <p class="eyebrow">
                  NOTARIUSX / BILLING
                </p>
                <h2 id="billing-modal-title">
                  Choose your plan<span class="heading-period">.</span>
                </h2>
              </div>
              <UButton
                type="button"
                color="neutral"
                variant="outline"
                class="billing-close-button"
                aria-label="Close plan selection"
                @click="upgradeModalOpen = false"
              >
                <UIcon name="i-lucide-x" />
              </UButton>
            </header>

            <div class="billing-plan-list">
              <button
                v-for="plan in availableBillingPlans"
                :key="plan.tier"
                type="button"
                class="billing-plan-option"
                :class="{ 'billing-plan-option-selected': selectedPlanTier === plan.tier }"
                :aria-pressed="selectedPlanTier === plan.tier"
                @click="selectedPlanTier = plan.tier"
              >
                <span class="billing-plan-copy">
                  <strong>{{ plan.name }}</strong>
                  <span>{{ plan.tier === 'starter' ? 'For focused teams' : plan.tier === 'pro' ? 'For growing operations' : 'For larger workspaces' }}</span>
                </span>
                <span class="billing-plan-price">
                  <strong>{{ formatBillingPrice(plan.amount) }}</strong>
                  <span>/ month</span>
                </span>
                <span
                  v-if="workspace.subscription_status === 'active' && workspace.plan_tier === plan.tier"
                  class="billing-current-plan"
                >
                  CURRENT
                </span>
              </button>
            </div>

            <p
              v-if="checkingMidtransConfig"
              class="billing-config-notice"
              role="status"
            >
              Checking Midtrans checkout configuration...
            </p>
            <p
              v-else-if="!midtransCheckoutEnabled"
              class="billing-config-notice"
              role="status"
            >
              Online checkout is disabled until Midtrans keys are configured.
            </p>
            <p
              v-if="checkoutError"
              class="notice notice-error billing-error"
              role="alert"
            >
              {{ checkoutError }}
            </p>

            <footer class="billing-modal-footer">
              <UButton
                type="button"
                color="neutral"
                variant="outline"
                class="billing-cancel-button"
                :disabled="startingCheckout"
                @click="upgradeModalOpen = false"
              >
                Cancel
              </UButton>
              <UButton
                type="button"
                color="neutral"
                class="billing-checkout-button"
                :loading="startingCheckout"
                :disabled="!midtransCheckoutEnabled || checkingMidtransConfig || startingCheckout || snapPopupOpen"
                @click="beginPlanCheckout"
              >
                Pay {{ formatBillingPrice(selectedBillingPlan.amount) }} / month
                <template #trailing>
                  <UIcon name="i-lucide-arrow-up-right" />
                </template>
              </UButton>
            </footer>
          </section>
        </div>

        <section
          v-if="memberFormOpen"
          class="member-form-panel"
          aria-labelledby="member-form-title"
        >
          <div class="member-form-heading">
            <div>
              <p class="eyebrow">
                WORKSPACE MEMBERS
              </p>
              <h2 id="member-form-title">
                Add a team member
              </h2>
            </div>
            <span class="panel-index">02</span>
          </div>
          <UForm
            :state="memberForm"
            class="member-form"
            @submit="createMember"
          >
            <UFormField
              label="Full name"
              name="name"
              required
            >
              <UInput
                v-model="memberForm.name"
                name="name"
                placeholder="e.g. Mike"
                autocomplete="name"
                required
              />
            </UFormField>
            <UFormField
              label="WhatsApp number"
              name="phoneNumber"
              required
            >
              <div
                class="member-phone-control"
                @focusout="closeCountryCodeMenuOnBlur"
              >
                <div class="member-country-code-picker">
                  <button
                    type="button"
                    class="member-country-code-trigger"
                    :aria-expanded="countryCodeMenuOpen"
                    aria-haspopup="listbox"
                    aria-label="Select country code"
                    @click="toggleCountryCodeMenu"
                  >
                    {{ memberCountryCode }}
                    <UIcon name="i-lucide-chevron-down" />
                  </button>
                  <div
                    v-if="countryCodeMenuOpen"
                    class="member-country-code-menu"
                  >
                    <div class="member-country-search-wrap">
                      <UIcon name="i-lucide-search" />
                      <input
                        ref="countryCodeSearchInput"
                        v-model="countryCodeSearchQuery"
                        type="text"
                        class="member-country-search"
                        placeholder="Search country or code"
                        role="combobox"
                        aria-label="Search countries and dialing codes"
                        aria-controls="country-code-options"
                        aria-autocomplete="list"
                        :aria-expanded="countryCodeMenuOpen"
                        @input="activeCountryCodeIndex = 0"
                        @keydown="handleCountryCodeKeydown"
                      >
                    </div>
                    <ul
                      id="country-code-options"
                      class="member-country-options"
                      role="listbox"
                      aria-label="Country dialing codes"
                    >
                      <li
                        v-for="(country, index) in filteredCountryDialingCodes"
                        :key="`${country.country}-${country.code}`"
                        role="presentation"
                      >
                        <button
                          type="button"
                          class="member-country-option"
                          :class="{
                            'member-country-option-active': index === activeCountryCodeIndex,
                            'member-country-option-selected': country.code === memberCountryCode
                          }"
                          role="option"
                          :aria-selected="country.code === memberCountryCode"
                          @mousedown.prevent
                          @click="selectCountryCode(country.code)"
                        >
                          <span>{{ country.country }}</span>
                          <strong>{{ country.code }}</strong>
                        </button>
                      </li>
                      <li
                        v-if="!filteredCountryDialingCodes.length"
                        class="member-country-empty"
                      >
                        No matching countries.
                      </li>
                    </ul>
                  </div>
                </div>
                <UInput
                  v-model="memberForm.phoneNumber"
                  class="member-phone-input"
                  type="tel"
                  name="phone_number"
                  placeholder="e.g. 415 555 0199"
                  autocomplete="tel-national"
                  required
                />
              </div>
            </UFormField>
            <div class="member-form-submit">
              <p
                v-if="memberError"
                class="notice notice-error"
                role="alert"
              >
                {{ memberError }}
              </p>
              <UButton
                type="submit"
                color="neutral"
                :loading="submittingMember"
                :disabled="submittingMember"
              >
                Save team member
                <template #trailing>
                  <UIcon name="i-lucide-arrow-up-right" />
                </template>
              </UButton>
            </div>
          </UForm>
        </section>

        <section
          class="team-panel scroll-reveal"
          data-scroll-reveal
          aria-labelledby="team-title"
        >
          <div class="section-heading">
            <div>
              <p class="eyebrow">
                WORKSPACE MEMBERS
              </p>
              <h2 id="team-title">
                Workspace Members<span class="heading-period">.</span>
              </h2>
            </div>
            <span class="activity-count">{{ String(teamMembers.length).padStart(2, '0') }} TOTAL</span>
          </div>

          <p
            v-if="teamActionError"
            class="notice notice-error"
            role="alert"
          >
            {{ teamActionError }}
          </p>
          <p
            v-if="teamActionNotice"
            class="notice"
            role="status"
          >
            {{ teamActionNotice }}
          </p>

          <div
            v-if="teamMembers.length"
            class="team-list"
          >
            <article
              v-for="member in teamMembers"
              :key="member.id"
              class="team-row scroll-reveal"
              data-scroll-reveal
            >
              <div class="member-identity">
                <span class="member-initial">{{ member.name.charAt(0).toUpperCase() }}</span>
                <div class="member-copy">
                  <h3>{{ member.name }}</h3>
                  <p>
                    {{ member.phone_number || 'No WhatsApp number' }}
                  </p>
                </div>
              </div>
              <span class="member-role">{{ member.role }}</span>
              <span
                class="member-status"
                :class="member.is_active ? 'member-status-active' : 'member-status-inactive'"
              >
                {{ member.is_active ? 'ACTIVE' : 'INACTIVE' }}
              </span>
              <div class="member-actions">
                <UButton
                  type="button"
                  color="neutral"
                  variant="outline"
                  class="member-action-button"
                  :disabled="memberActionPendingId !== null"
                  :aria-label="`Copy submit link for ${member.name}`"
                  @click="copySubmitLink(member)"
                >
                  Copy Submit Link
                </UButton>
                <UButton
                  type="button"
                  color="neutral"
                  variant="outline"
                  class="member-action-button"
                  :loading="memberActionPendingId === `${member.id}:reset`"
                  :disabled="memberActionPendingId !== null"
                  :aria-label="`Reset submit link for ${member.name}`"
                  @click="resetSubmitLink(member)"
                >
                  Reset Link
                </UButton>
                <UButton
                  type="button"
                  color="neutral"
                  variant="outline"
                  class="member-action-button"
                  :loading="memberActionPendingId === `${member.id}:toggle`"
                  :disabled="memberActionPendingId !== null"
                  :aria-label="`${member.is_active ? 'Deactivate' : 'Activate'} ${member.name}`"
                  @click="toggleMemberActive(member)"
                >
                  {{ member.is_active ? 'Deactivate' : 'Activate' }}
                </UButton>
                <UButton
                  type="button"
                  color="error"
                  variant="outline"
                  class="member-action-button member-delete-button"
                  :loading="memberActionPendingId === `${member.id}:delete`"
                  :disabled="memberActionPendingId !== null"
                  :aria-label="`Delete ${member.name}`"
                  @click="deleteMember(member.id)"
                >
                  <UIcon name="i-lucide-trash-2" />
                </UButton>
              </div>
            </article>
          </div>

          <div
            v-else
            class="empty-team"
          >
            <span class="empty-mark">—</span>
            <div>
              <h3>No team members yet.</h3>
              <p>Add your first team member to get started.</p>
            </div>
          </div>
        </section>

        <section
          class="activity-panel scroll-reveal"
          data-scroll-reveal
          aria-labelledby="activity-title"
        >
          <div class="section-heading">
            <div>
              <p class="eyebrow">
                RECENT ACTIVITY
              </p>
              <h2 id="activity-title">
                Recent Receipts<span class="heading-period">.</span>
              </h2>
            </div>
            <div class="receipt-heading-actions">
              <span class="activity-count">{{ String(receipts.length).padStart(2, '0') }} RECENT</span>
              <UButton
                type="button"
                color="neutral"
                variant="outline"
                class="receipt-toggle-button"
                :loading="receiptExtracting"
                :disabled="receiptExtracting"
                @click="openReceiptWebcam"
              >
                Scan webcam
                <template #trailing>
                  <UIcon name="i-lucide-webcam" />
                </template>
              </UButton>
              <UButton
                type="button"
                color="neutral"
                variant="outline"
                class="receipt-toggle-button"
                :loading="receiptExtracting"
                :disabled="receiptExtracting"
                @click="openReceiptPhotoPicker"
              >
                Upload Photo
                <template #trailing>
                  <UIcon name="i-lucide-camera" />
                </template>
              </UButton>
              <input
                ref="receiptFileInput"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                capture="environment"
                class="receipt-file-input"
                @change="handleReceiptPhotoChange"
              >
            </div>
          </div>

          <UModal
            v-model:open="receiptWebcamOpen"
            :ui="{ content: 'camera-modal-content' }"
            title="Live receipt scan"
          >
            <template #body>
              <div class="camera-device-picker">
                <label for="receipt-camera-select">Camera</label>
                <select
                  id="receipt-camera-select"
                  :value="selectedReceiptCameraId"
                  :disabled="receiptCameraDevices.length === 0"
                  @change="handleReceiptCameraChange"
                >
                  <option
                    value=""
                    disabled
                  >
                    {{ receiptCameraDevices.length ? 'Select a camera' : 'Detecting cameras...' }}
                  </option>
                  <option
                    v-for="(device, index) in receiptCameraDevices"
                    :key="device.deviceId"
                    :value="device.deviceId"
                  >
                    {{ device.label || `Camera ${index + 1}` }}
                  </option>
                </select>
              </div>
              <p
                v-if="receiptCameraMessage"
                class="camera-fallback"
                role="status"
              >
                {{ receiptCameraMessage }}
              </p>
              <div
                ref="receiptCameraStageRef"
                class="receipt-webcam-stage"
                role="button"
                tabindex="0"
                aria-label="Capture and scan receipt"
                :aria-busy="receiptCameraCapturePending"
                @click="captureReceiptWebcam"
                @keydown.enter.prevent="captureReceiptWebcam"
                @keydown.space.prevent="captureReceiptWebcam"
              >
                <video
                  ref="receiptVideoRef"
                  class="receipt-webcam-video"
                  autoplay
                  playsinline
                  @canplay="handleReceiptCameraReady"
                  @playing="handleReceiptCameraReady"
                  @error="handleReceiptCameraError"
                />
                <div
                  class="receipt-camera-frame"
                  aria-hidden="true"
                >
                  <span class="receipt-grid-line receipt-grid-v-one" />
                  <span class="receipt-grid-line receipt-grid-v-two" />
                  <span class="receipt-grid-line receipt-grid-h-one" />
                  <span class="receipt-grid-line receipt-grid-h-two" />
                </div>
              </div>
              <div class="camera-actions">
                <UButton
                  type="button"
                  color="neutral"
                  :loading="receiptCameraCapturePending"
                  :disabled="receiptCameraCapturePending"
                  @click="captureReceiptWebcam"
                >
                  <UIcon name="i-lucide-scan-line" />
                  Capture & scan
                </UButton>
                <UButton
                  type="button"
                  color="neutral"
                  variant="outline"
                  @click="stopReceiptWebcam"
                >
                  Cancel
                </UButton>
              </div>
            </template>
          </UModal>

          <section
            v-if="receiptFormOpen"
            class="receipt-form-panel"
            aria-labelledby="receipt-form-title"
          >
            <div class="receipt-form-heading">
              <div>
                <p class="eyebrow">
                  PHOTO PREVIEW
                </p>
                <h3 id="receipt-form-title">
                  Review extracted details
                </h3>
              </div>
              <UButton
                type="button"
                color="neutral"
                variant="outline"
                class="receipt-preview-close"
                aria-label="Close receipt preview"
                @click="resetReceiptPreview"
              >
                <UIcon name="i-lucide-x" />
              </UButton>
            </div>
            <div class="receipt-preview-layout">
              <div class="receipt-photo-preview">
                <img
                  v-if="receiptPreviewUrl"
                  :src="receiptPreviewUrl"
                  alt="Selected receipt"
                >
                <div
                  v-if="receiptExtracting"
                  class="receipt-photo-loading"
                  role="status"
                >
                  <UIcon
                    name="i-lucide-loader-circle"
                    class="receipt-loading-icon"
                  />
                  Extracting receipt details...
                </div>
              </div>
              <UForm
                :state="receiptForm"
                class="receipt-form"
                @submit="recordReceipt"
              >
                <UFormField
                  label="Merchant name"
                  name="merchantName"
                  required
                >
                  <UInput
                    v-model="receiptForm.merchantName"
                    name="merchant_name"
                    required
                  />
                </UFormField>
                <UFormField
                  label="Receipt number"
                  name="receiptNumber"
                >
                  <UInput
                    v-model="receiptForm.receiptNumber"
                    name="receipt_number"
                  />
                </UFormField>
                <UFormField
                  label="Transaction date"
                  name="transactionDate"
                  required
                >
                  <UInput
                    v-model="receiptForm.transactionDate"
                    type="date"
                    name="transaction_date"
                    required
                  />
                </UFormField>
                <UFormField
                  label="Transaction time"
                  name="transactionTime"
                >
                  <UInput
                    v-model="receiptForm.transactionTime"
                    type="time"
                    name="transaction_time"
                  />
                </UFormField>
                <UFormField
                  label="Currency"
                  name="currencyCode"
                  required
                >
                  <UInput
                    v-model="receiptForm.currencyCode"
                    name="currency_code"
                    maxlength="3"
                    required
                  />
                </UFormField>
                <UFormField
                  label="Total amount"
                  name="totalAmount"
                  required
                >
                  <UInput
                    v-model="receiptForm.totalAmount"
                    type="number"
                    name="total_amount"
                    min="0"
                    step="0.01"
                    required
                  />
                </UFormField>
                <UFormField
                  label="Tax or service"
                  name="taxOrService"
                >
                  <UInput
                    v-model="receiptForm.taxOrService"
                    type="number"
                    name="tax_or_service"
                    min="0"
                    step="0.01"
                  />
                </UFormField>
                <UFormField
                  label="Category"
                  name="category"
                  required
                >
                  <UInput
                    v-model="receiptForm.category"
                    name="category"
                    required
                  />
                </UFormField>
                <UFormField
                  label="Notes"
                  name="notes"
                  class="receipt-notes-field"
                >
                  <UTextarea
                    v-model="receiptForm.notes"
                    name="notes"
                    :rows="3"
                  />
                </UFormField>
                <div class="receipt-form-submit">
                  <p
                    v-if="receiptFormError"
                    class="notice notice-error"
                    role="alert"
                  >
                    {{ receiptFormError }}
                  </p>
                  <UButton
                    type="submit"
                    color="neutral"
                    :loading="submittingReceipt"
                    :disabled="submittingReceipt || receiptExtracting"
                  >
                    Confirm and save
                    <template #trailing>
                      <UIcon name="i-lucide-arrow-up-right" />
                    </template>
                  </UButton>
                </div>
              </UForm>
            </div>
          </section>

          <p
            v-if="receiptActionError"
            class="notice notice-error receipt-action-error"
            role="alert"
          >
            {{ receiptActionError }}
          </p>

          <div
            v-if="receipts.length"
            class="receipt-list"
          >
            <article
              v-for="(receipt, receiptIndex) in receipts"
              :key="String(receipt.id ?? receipt.receipt_number ?? receiptIndex)"
              class="receipt-row scroll-reveal"
              data-scroll-reveal
            >
              <span class="receipt-number">{{ String(receiptIndex + 1).padStart(2, '0') }}</span>
              <div class="receipt-main">
                <h3>{{ receipt.merchant_name || 'Unnamed merchant' }}</h3>
                <p class="receipt-details">
                  <span>{{ receiptDate(receipt) }}</span>
                  <span>{{ receipt.category || 'Uncategorized' }}</span>
                  <span>{{ receiptMemberName(receipt) }}</span>
                </p>
                <UButton
                  v-if="receipt.drive_file_url"
                  type="button"
                  color="neutral"
                  variant="link"
                  class="receipt-file-link"
                  :loading="openingReceiptFileId === String(receipt.id)"
                  :disabled="openingReceiptFileId !== null"
                  @click="openReceiptFile(receipt)"
                >
                  View receipt file
                  <UIcon name="i-lucide-arrow-up-right" />
                </UButton>
              </div>
              <div class="receipt-review">
                <div class="receipt-financials">
                  <span :class="`receipt-status receipt-status-${receiptStatus(receipt)}`">
                    {{ receiptStatus(receipt).toUpperCase() }}
                  </span>
                  <strong class="receipt-amount">{{ receiptAmount(receipt) }}</strong>
                  <span
                    v-if="receiptTax(receipt) > 0"
                    class="receipt-tax"
                  >
                    Tax {{ formatCurrencyAmount(receipt.tax_amount, receipt.currency_code) }}
                  </span>
                </div>
                <div class="receipt-actions">
                  <UButton
                    type="button"
                    color="neutral"
                    variant="outline"
                    class="receipt-action-button"
                    :loading="receiptActionPendingId === `${receipt.id}:approved`"
                    :disabled="receiptActionPendingId !== null || receiptStatus(receipt) === 'approved'"
                    @click="updateReceiptStatus(receipt, 'approved')"
                  >
                    Approve
                  </UButton>
                  <UButton
                    type="button"
                    color="neutral"
                    variant="outline"
                    class="receipt-action-button"
                    :loading="receiptActionPendingId === `${receipt.id}:rejected`"
                    :disabled="receiptActionPendingId !== null || receiptStatus(receipt) === 'rejected'"
                    @click="updateReceiptStatus(receipt, 'rejected')"
                  >
                    Reject
                  </UButton>
                  <UButton
                    type="button"
                    color="error"
                    variant="outline"
                    class="receipt-action-button receipt-delete-button"
                    :loading="receiptActionPendingId === `${receipt.id}:delete`"
                    :disabled="receiptActionPendingId !== null"
                    :aria-label="`Delete ${receipt.merchant_name || 'receipt'}`"
                    @click="deleteReceipt(receipt)"
                  >
                    <UIcon name="i-lucide-trash-2" />
                  </UButton>
                </div>
              </div>
            </article>
          </div>

          <div
            v-else
            class="empty-activity"
          >
            <span class="empty-mark">—</span>
            <div>
              <h3>No receipts yet.</h3>
              <p>Recent receipts will appear here as transactions are recorded.</p>
            </div>
          </div>

          <div class="activity-footer">
            <span>WORKSPACE DATA</span>
            <span>NotariusX / 2026</span>
          </div>
        </section>
      </template>

      <footer class="page-footer">
        <span>NotariusX © 2026</span>
        <span>WORK, WITH CLARITY.</span>
      </footer>
    </div>
  </main>
</template>

<style scoped>
.dashboard {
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

.brand {
  display: inline-flex;
  align-items: center;
  gap: 11px;
  color: #f5f7fb;
  font-size: 13px;
  font-weight: 800;
  letter-spacing: -0.04em;
  text-decoration: none;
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

.history-link {
  color: #aab1bf;
  font-size: 10px;
  font-weight: 650;
  letter-spacing: 0;
  text-decoration: none;
}

.history-link:hover {
  color: #f5f7fb;
}

.user-email {
  color: #9299a8;
  font-size: 12px;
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

.dashboard-content {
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

.eyebrow {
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

.heading-date {
  margin: 0 0 5px;
  color: #9299a8;
  font-size: 11px;
  letter-spacing: 0;
}

.notice {
  margin: 0 0 18px;
  padding: 12px 14px;
  border-left: 3px solid #ff7b83;
  background: #10131b;
  font-size: 12px;
  letter-spacing: 0;
}

.notice-error {
  color: #ff9a9a;
}

.workspace-error-detail {
  margin-top: -10px;
  overflow-wrap: anywhere;
  font-size: 10px;
}

.billing-notice {
  border-left-color: #74a3ff;
  color: #c5d6ff;
}

.loading-state {
  display: flex;
  min-height: 220px;
  align-items: center;
  justify-content: center;
  gap: 12px;
  color: #9299a8;
  font-size: 12px;
  letter-spacing: 0;
}

.loading-mark {
  width: 9px;
  height: 9px;
  background: #74a3ff;
  animation: pulse 900ms ease-in-out infinite alternate;
}

.setup-panel {
  max-width: 700px;
  padding: clamp(28px, 6vw, 64px);
  border: 1px solid rgba(255, 255, 255, 0.09);
  background: #10131b;
}

.setup-panel h2 {
  margin: 24px 0 15px;
  font-size: clamp(36px, 6vw, 60px);
  font-weight: 650;
  line-height: 1.02;
  letter-spacing: -0.075em;
}

.setup-description {
  max-width: 420px;
  margin: 0;
  color: #9da4b2;
  font-size: 13px;
  line-height: 1.7;
  letter-spacing: 0;
}

.setup-form {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: end;
  gap: 14px;
  margin-top: 32px;
}

.setup-form :deep(label),
.member-form :deep(label) {
  color: #d6dae3;
  font-size: 11px;
  font-weight: 650;
  letter-spacing: 0;
}

.setup-form :deep(input),
.member-form :deep(input:not(.member-country-search)) {
  height: 42px;
  min-height: 42px;
  padding: 0 12px;
  border-radius: 0;
  border-color: rgba(255, 255, 255, 0.1);
  background: rgba(5, 7, 11, 0.7);
  color: #f3f5f9;
  font-size: 12px;
  line-height: 1;
  letter-spacing: 0;
}

.setup-form > :deep(button),
.member-form-submit :deep(button) {
  min-height: 42px;
  border-radius: 0;
  background: #e9efff;
  color: #111827;
  font-size: 11px;
  font-weight: 650;
  letter-spacing: 0;
}

.overview-grid {
  display: grid;
  grid-template-columns: 1.45fr 1fr 1fr;
  grid-template-rows: minmax(190px, auto) minmax(170px, auto);
  gap: 12px;
}

.business-panel,
.metric-card,
.action-card {
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: clamp(20px, 3vw, 34px);
  border: 1px solid rgba(255, 255, 255, 0.09);
}

.business-panel {
  grid-row: span 2;
  overflow: hidden;
  background: #10131b;
  color: #f5f7fb;
}

.business-panel::after {
  position: absolute;
  right: -40px;
  bottom: 38px;
  width: 190px;
  height: 190px;
  border: 1px solid rgba(255, 255, 255, 0.16);
  content: "";
  transform: rotate(45deg);
}

.panel-topline,
.metric-topline {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.business-panel .eyebrow,
.business-panel .workspace-index {
  color: #9299a8;
}

.workspace-index,
.activity-count,
.panel-index {
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.13em;
}

.business-panel h2 {
  position: relative;
  z-index: 1;
  max-width: 480px;
  margin: auto 0 8px;
  font-size: clamp(35px, 5.3vw, 65px);
  font-weight: 650;
  line-height: 0.98;
  letter-spacing: -0.075em;
  overflow-wrap: anywhere;
}

.business-caption {
  position: relative;
  z-index: 1;
  margin: 0 0 28px;
  color: #9299a8;
  font-size: 11px;
  letter-spacing: 0;
}

.business-bottom {
  position: relative;
  z-index: 1;
  display: flex;
  align-items: center;
  gap: 10px;
  color: #9299a8;
  font-size: 8px;
  font-weight: 700;
  letter-spacing: 0.16em;
}

.accent-rule {
  width: 24px;
  height: 2px;
  background: #74a3ff;
}

.metric-card {
  min-width: 0;
  background: #10131b;
}

.subscription-card {
  align-items: flex-start;
}

.metric-topline .eyebrow {
  color: #8caef3;
}

.metric-topline :deep(svg) {
  color: #74a3ff;
  font-size: 17px;
}

.metric-value {
  margin: auto 0 0;
  font-size: clamp(42px, 5vw, 64px);
  font-weight: 650;
  line-height: 1;
  letter-spacing: -0.08em;
}

.metric-status {
  max-width: 100%;
  font-size: clamp(22px, 2.6vw, 31px);
  line-height: 1.08;
  text-transform: capitalize;
  overflow-wrap: anywhere;
}

.metric-caption {
  margin: 9px 0 0;
  color: #9299a8;
  font-size: 10px;
  letter-spacing: 0;
}

.upgrade-plan-button {
  min-height: 32px;
  margin-top: 15px;
  border-radius: 0;
  border-color: rgba(116, 163, 255, 0.45);
  color: #c5d6ff;
  font-size: 9px;
  letter-spacing: 0;
}

.upgrade-plan-button:hover {
  background: rgba(36, 92, 212, 0.2);
}

.billing-modal-backdrop {
  position: fixed;
  z-index: 1000;
  inset: 0;
  display: grid;
  place-items: center;
  padding: 22px;
  background: rgba(3, 5, 9, 0.82);
}

.billing-modal {
  width: min(620px, 100%);
  max-height: calc(100vh - 44px);
  padding: clamp(22px, 4vw, 36px);
  overflow-y: auto;
  border: 1px solid rgba(116, 163, 255, 0.35);
  background: #10131b;
  box-shadow: 0 24px 70px rgba(0, 0, 0, 0.65);
}

.billing-modal-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 20px;
  margin-bottom: 24px;
}

.billing-modal-header h2 {
  margin: 8px 0 0;
  font-size: clamp(25px, 5vw, 34px);
  font-weight: 650;
  letter-spacing: -0.07em;
}

.billing-close-button,
.billing-cancel-button {
  min-height: 34px;
  border-radius: 0;
  border-color: rgba(255, 255, 255, 0.16);
  color: #d6dae3;
  font-size: 10px;
}

.billing-plan-list {
  display: grid;
  gap: 9px;
}

.billing-plan-option {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: 14px;
  width: 100%;
  padding: 15px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 0;
  background: #090c12;
  color: #f3f5f9;
  text-align: left;
  cursor: pointer;
}

.billing-plan-option:hover,
.billing-plan-option-selected {
  border-color: rgba(116, 163, 255, 0.8);
  background: rgba(36, 92, 212, 0.15);
}

.billing-plan-copy,
.billing-plan-price {
  display: grid;
  gap: 5px;
}

.billing-plan-copy strong {
  font-size: 13px;
  font-weight: 700;
}

.billing-plan-copy span,
.billing-plan-price span {
  color: #9299a8;
  font-size: 9px;
}

.billing-plan-price {
  justify-items: end;
}

.billing-plan-price strong {
  color: #dce8ff;
  font-size: 13px;
  font-weight: 700;
}

.billing-current-plan {
  grid-column: 1 / -1;
  justify-self: start;
  color: #8eaff7;
  font-size: 8px;
  font-weight: 700;
  letter-spacing: 0.12em;
}

.billing-config-notice {
  margin: 16px 0 0;
  color: #8eaff7;
  font-size: 10px;
  line-height: 1.6;
}

.billing-error {
  margin: 14px 0 0;
}

.billing-modal-footer {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 9px;
  margin-top: 24px;
  padding-top: 16px;
  border-top: 1px solid rgba(255, 255, 255, 0.1);
}

.billing-checkout-button {
  min-height: 38px;
  border-radius: 0;
  background: #245cd4;
  color: #fff;
  font-size: 10px;
  font-weight: 650;
  letter-spacing: 0;
}

.billing-checkout-button:hover:not(:disabled) {
  background: #3974f2;
}

.action-card {
  align-items: flex-start;
  background: #245cd4;
  border-color: #245cd4;
  color: #fff;
}

.action-card .eyebrow {
  color: rgba(255, 255, 255, 0.78);
}

.action-card h3 {
  margin: auto 0 20px;
  font-size: clamp(24px, 3vw, 34px);
  font-weight: 650;
  line-height: 1.02;
  letter-spacing: -0.07em;
}

.team-card-actions {
  display: grid;
  gap: 8px;
}

.add-member-button {
  min-height: 36px;
  border-radius: 0;
  background: #080a0f;
  color: #fff;
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0;
}

.member-form-panel {
  margin-top: 26px;
  padding: clamp(22px, 4vw, 36px);
  border: 1px solid rgba(255, 255, 255, 0.09);
  background: #10131b;
}

.member-form-heading {
  display: flex;
  align-items: start;
  justify-content: space-between;
  margin-bottom: 25px;
}

.member-form-heading h2 {
  margin: 8px 0 0;
  font-size: 25px;
  font-weight: 650;
  letter-spacing: -0.065em;
}

.panel-index {
  color: #727b8c;
}

.member-form {
  display: grid;
  max-width: 800px;
  grid-template-columns: minmax(190px, 230px) minmax(0, 320px) minmax(160px, 190px);
  align-items: end;
  gap: 16px;
}

.member-phone-control {
  position: relative;
  display: flex;
  min-width: 0;
  align-items: stretch;
}

.member-phone-input {
  min-width: 0;
  flex: 1;
}

.member-phone-control :deep(input) {
  border-left: 0;
}

.member-country-code-picker {
  position: relative;
  flex: 0 0 88px;
}

.member-country-code-trigger {
  display: flex;
  width: 100%;
  height: 42px;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 0 8px;
  border: 1px solid rgba(116, 163, 255, 0.42);
  border-radius: 0;
  background: rgba(36, 92, 212, 0.14);
  color: #c5d6ff;
  font-size: 11px;
  font-weight: 700;
  line-height: 1;
  cursor: pointer;
}

.member-country-code-trigger:hover,
.member-country-code-trigger:focus-visible {
  background: rgba(36, 92, 212, 0.3);
}

.member-country-code-trigger :deep(svg) {
  font-size: 11px;
}

.member-country-code-menu {
  position: absolute;
  z-index: 20;
  top: calc(100% + 5px);
  left: 0;
  width: min(290px, calc(100vw - 48px));
  border: 1px solid rgba(116, 163, 255, 0.42);
  background: #0b0e15;
  box-shadow: 0 12px 30px rgba(0, 0, 0, 0.55);
}

.member-country-search-wrap {
  display: flex;
  min-height: 38px;
  align-items: center;
  gap: 8px;
  padding: 0 10px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.12);
  color: #8eaff7;
}

.member-country-search-wrap :deep(svg) {
  flex: 0 0 auto;
  font-size: 13px;
}

.member-country-search {
  width: 100%;
  min-height: 36px;
  padding: 0;
  border: 0;
  outline: 0;
  background: transparent;
  color: #f3f5f9;
  font-size: 11px;
  line-height: 1;
}

.member-country-search::placeholder {
  color: #727b8c;
}

.member-country-options {
  max-height: 220px;
  margin: 0;
  padding: 4px 0;
  overflow-y: auto;
  list-style: none;
  overscroll-behavior: contain;
  scrollbar-color: #39445a #0b0e15;
  scrollbar-width: thin;
}

.member-country-option {
  display: flex;
  width: 100%;
  min-height: 32px;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 5px 10px;
  border: 0;
  background: transparent;
  color: #d6dae3;
  font-size: 10px;
  text-align: left;
  cursor: pointer;
}

.member-country-option-active,
.member-country-option:hover {
  background: rgba(36, 92, 212, 0.22);
}

.member-country-option strong {
  color: #8eaff7;
  font-size: 10px;
}

.member-country-option-selected span {
  color: #f3f5f9;
}

.member-country-empty {
  padding: 12px 10px;
  color: #9299a8;
  font-size: 10px;
}

.member-form-submit {
  display: flex;
  grid-column: 1 / -1;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.member-form-submit .notice {
  margin: 0;
}

.scroll-reveal {
  opacity: 0;
  transform: translateY(16px);
  transition:
    opacity 450ms ease-out var(--scroll-reveal-delay, 0ms),
    transform 450ms ease-out var(--scroll-reveal-delay, 0ms);
}

.scroll-reveal.is-scroll-visible {
  opacity: 1;
  transform: translateY(0);
}

@media (prefers-reduced-motion: reduce) {
  .scroll-reveal {
    opacity: 1;
    transform: none;
    transition: none;
  }
}

.team-panel {
  margin-top: 52px;
  border-top: 1px solid rgba(255, 255, 255, 0.2);
}

.team-list {
  border-top: 1px solid rgba(255, 255, 255, 0.09);
}

.team-row {
  display: grid;
  min-height: 82px;
  grid-template-columns: minmax(0, 1fr) minmax(90px, 0.35fr) minmax(80px, 0.3fr) auto;
  align-items: center;
  gap: 18px;
  padding: 12px 0;
  border-bottom: 1px solid rgba(255, 255, 255, 0.09);
}

.member-identity {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 13px;
}

.member-initial {
  display: grid;
  width: 36px;
  height: 36px;
  flex: 0 0 36px;
  place-items: center;
  border: 1px solid rgba(116, 163, 255, 0.4);
  background: rgba(36, 92, 212, 0.16);
  color: #a9c2ff;
  font-size: 13px;
  font-weight: 700;
}

.member-copy {
  min-width: 0;
}

.member-copy h3 {
  overflow: hidden;
  margin: 0;
  font-size: 13px;
  font-weight: 650;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.member-copy p {
  overflow: hidden;
  margin: 5px 0 0;
  color: #9299a8;
  font-size: 10px;
  letter-spacing: 0;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.member-role {
  color: #d6dae3;
  font-size: 11px;
  text-transform: capitalize;
}

.member-status {
  font-size: 8px;
  font-weight: 700;
  letter-spacing: 0.12em;
}

.member-status-active {
  color: #8eaff7;
}

.member-status-inactive {
  color: #9299a8;
}

.member-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
}

.member-action-button {
  min-height: 32px;
  border-radius: 0;
  border-color: rgba(255, 255, 255, 0.14);
  font-size: 9px;
  letter-spacing: 0;
}

.member-delete-button {
  width: 34px;
  justify-content: center;
  color: #ff9a9a;
}

.empty-team {
  display: flex;
  min-height: 110px;
  align-items: center;
  gap: 17px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.09);
}

.empty-team h3 {
  margin: 0;
  font-size: 13px;
  font-weight: 650;
}

.empty-team p {
  margin: 6px 0 0;
  color: #9299a8;
  font-size: 11px;
  letter-spacing: 0;
}

.activity-panel {
  margin-top: 52px;
  border-top: 1px solid rgba(255, 255, 255, 0.2);
}

.section-heading {
  display: flex;
  align-items: end;
  justify-content: space-between;
  padding: 23px 0 20px;
}

.section-heading h2 {
  margin: 8px 0 0;
  font-size: 34px;
  font-weight: 650;
  letter-spacing: -0.075em;
}

.activity-count {
  padding-bottom: 6px;
  color: #9299a8;
}

.receipt-heading-actions {
  display: flex;
  align-items: center;
  gap: 16px;
}

.receipt-file-input {
  display: none;
}

.receipt-webcam-stage {
  position: relative;
  width: 100%;
  min-height: 320px;
  max-height: 70vh;
  overflow: hidden;
  background: #050608;
  cursor: crosshair;
}

.receipt-webcam-video {
  display: block;
  width: 100%;
  min-height: 320px;
  max-height: 70vh;
  object-fit: cover;
}

.receipt-camera-frame {
  position: absolute;
  left: 9%;
  top: 16%;
  width: 82%;
  height: 68%;
  border: 2px solid #fff;
  box-shadow: 0 0 0 999px rgba(0, 0, 0, .42);
  pointer-events: none;
}

.receipt-grid-line {
  position: absolute;
  background: rgba(255, 255, 255, .58);
}

.receipt-grid-v-one,
.receipt-grid-v-two {
  top: 0;
  bottom: 0;
  width: 1px;
}

.receipt-grid-v-one { left: 33.333%; }
.receipt-grid-v-two { left: 66.666%; }

.receipt-grid-h-one,
.receipt-grid-h-two {
  left: 0;
  right: 0;
  height: 1px;
}

.receipt-grid-h-one { top: 33.333%; }
.receipt-grid-h-two { top: 66.666%; }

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

.camera-actions {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  padding-top: 12px;
}

.receipt-toggle-button,
.receipt-action-button {
  border-radius: 0;
  border-color: rgba(116, 163, 255, 0.45);
  color: #c5d6ff;
  letter-spacing: 0;
}

.receipt-toggle-button {
  min-height: 27px;
  padding: 0 8px;
  font-size: 8px;
  font-weight: 650;
  letter-spacing: 0.02em;
}

.receipt-action-button {
  min-height: 34px;
  font-size: 9px;
}

.receipt-toggle-button:hover,
.receipt-action-button:hover:not(:disabled) {
  background: rgba(36, 92, 212, 0.2);
}

.receipt-form-panel {
  margin-bottom: 20px;
  padding: clamp(20px, 3vw, 30px);
  border: 1px solid rgba(116, 163, 255, 0.3);
  background: #10131b;
}

.receipt-form-heading {
  display: flex;
  align-items: start;
  justify-content: space-between;
  margin-bottom: 22px;
}

.receipt-form-heading h3 {
  margin: 8px 0 0;
  font-size: 22px;
  font-weight: 650;
  letter-spacing: -0.06em;
}

.receipt-pending-default {
  color: #8eaff7;
  font-size: 8px;
  font-weight: 700;
  letter-spacing: 0.12em;
}

.receipt-file-input {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  clip-path: inset(50%);
  white-space: nowrap;
}

.receipt-preview-close {
  min-height: 34px;
  border-radius: 0;
  border-color: rgba(255, 255, 255, 0.16);
}

.receipt-preview-layout {
  display: grid;
  grid-template-columns: minmax(240px, 0.85fr) minmax(0, 1.4fr);
  align-items: start;
  gap: clamp(20px, 3vw, 36px);
}

.receipt-photo-preview {
  position: sticky;
  top: 20px;
  display: grid;
  min-height: 360px;
  place-items: center;
  overflow: hidden;
  border: 1px solid rgba(255, 255, 255, 0.12);
  background: #080a0f;
}

.receipt-photo-preview img {
  width: 100%;
  max-height: 620px;
  object-fit: contain;
}

.receipt-photo-loading {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  background: rgba(8, 10, 15, 0.82);
  color: #d6dae3;
  font-size: 11px;
  letter-spacing: 0;
}

.receipt-loading-icon {
  animation: receipt-loading-spin 1s linear infinite;
}

@keyframes receipt-loading-spin {
  to {
    transform: rotate(360deg);
  }
}

.receipt-form {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  align-items: end;
  gap: 16px;
}

.receipt-notes-field {
  grid-column: span 2;
}

.receipt-form :deep(label) {
  color: #d6dae3;
  font-size: 10px;
  font-weight: 650;
  letter-spacing: 0;
}

.receipt-form :deep(input) {
  min-height: 40px;
  border-radius: 0;
  border-color: rgba(255, 255, 255, 0.12);
  background: rgba(5, 7, 11, 0.7);
  color: #f3f5f9;
  font-size: 11px;
  letter-spacing: 0;
}

.receipt-form-select {
  width: 100%;
  height: 40px;
  padding: 0 34px 0 11px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 0;
  background: rgba(5, 7, 11, 0.7);
  color: #f3f5f9;
  font-size: 11px;
  line-height: 1;
  appearance: none;
}

.receipt-native-select-wrap {
  position: relative;
}

.receipt-select-chevron {
  position: absolute;
  top: 50%;
  right: 12px;
  color: #9299a8;
  font-size: 13px;
  pointer-events: none;
  transform: translateY(-50%);
}

.receipt-form-select option {
  background: #10131b;
  color: #f3f5f9;
}

.receipt-total-field {
  z-index: 1;
}

.currency-picker-wrap {
  position: relative;
}

.currency-amount-control,
.currency-tax-control {
  display: flex;
  min-width: 0;
  align-items: stretch;
}

.currency-amount-control :deep(input),
.currency-tax-control :deep(input) {
  min-width: 0;
  border-radius: 0;
}

.currency-amount-control :deep(input) {
  border-left: 0;
}

.currency-picker-trigger,
.currency-tax-code {
  display: inline-flex;
  min-width: 66px;
  min-height: 40px;
  align-items: center;
  justify-content: center;
  gap: 7px;
  padding: 0 9px;
  border: 1px solid rgba(116, 163, 255, 0.42);
  border-radius: 0;
  background: rgba(36, 92, 212, 0.14);
  color: #c5d6ff;
  font-size: 10px;
  font-weight: 700;
  line-height: 1;
}

.currency-picker-trigger {
  cursor: pointer;
}

.currency-picker-trigger:hover,
.currency-picker-trigger:focus-visible {
  background: rgba(36, 92, 212, 0.3);
}

.currency-picker-trigger :deep(svg) {
  font-size: 11px;
}

.currency-tax-code {
  border-color: rgba(255, 255, 255, 0.12);
  background: rgba(255, 255, 255, 0.04);
  color: #d6dae3;
}

.currency-tax-control :deep(input) {
  border-left: 0;
}

.currency-picker-menu {
  position: absolute;
  z-index: 10;
  top: calc(100% + 5px);
  left: 0;
  width: min(320px, 100%);
  border: 1px solid rgba(116, 163, 255, 0.42);
  background: #0b0e15;
  box-shadow: 0 12px 30px rgba(0, 0, 0, 0.55);
}

.currency-search-wrap {
  display: flex;
  min-height: 38px;
  align-items: center;
  gap: 8px;
  padding: 0 10px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.12);
  color: #8eaff7;
}

.currency-search-wrap :deep(svg) {
  flex: 0 0 auto;
  font-size: 13px;
}

.currency-search-input {
  width: 100%;
  min-height: 36px;
  border: 0;
  outline: 0;
  background: transparent;
  color: #f3f5f9;
  font-size: 11px;
  line-height: 1;
}

.currency-search-input::placeholder {
  color: #727b8c;
}

.currency-options-list {
  max-height: 220px;
  margin: 0;
  padding: 4px 0;
  overflow-y: auto;
  list-style: none;
  overscroll-behavior: contain;
  scrollbar-color: #39445a #0b0e15;
  scrollbar-width: thin;
}

.currency-option {
  display: flex;
  width: 100%;
  min-height: 32px;
  align-items: center;
  gap: 10px;
  padding: 5px 10px;
  border: 0;
  background: transparent;
  color: #d6dae3;
  text-align: left;
  cursor: pointer;
}

.currency-option-active,
.currency-option:hover {
  background: rgba(36, 92, 212, 0.22);
}

.currency-option-selected .currency-option-code {
  color: #8eaff7;
}

.currency-option-code {
  min-width: 34px;
  color: #f3f5f9;
  font-size: 10px;
  font-weight: 700;
}

.currency-option-name {
  overflow: hidden;
  color: #9299a8;
  font-size: 10px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.currency-empty {
  padding: 12px 10px;
  color: #9299a8;
  font-size: 10px;
}

.receipt-url-field {
  grid-column: span 2;
}

.receipt-form-submit {
  display: flex;
  grid-column: 1 / -1;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.receipt-form-submit .notice {
  margin: 0;
}

.receipt-form-submit :deep(button) {
  min-height: 40px;
  border-radius: 0;
  background: #245cd4;
  color: #fff;
  font-size: 10px;
  font-weight: 650;
  letter-spacing: 0;
}

.receipt-action-error {
  margin: 0 0 12px;
}

.receipt-row {
  display: grid;
  grid-template-columns: 34px minmax(0, 1fr) minmax(240px, auto);
  align-items: start;
  gap: 14px;
  padding: 17px 0;
  border-top: 1px solid rgba(255, 255, 255, 0.09);
}

.receipt-number {
  padding-top: 3px;
  color: #727b8c;
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.08em;
}

.receipt-main h3 {
  margin: 0;
  font-size: 13px;
  font-weight: 650;
  letter-spacing: -0.02em;
  overflow-wrap: anywhere;
}

.receipt-main p {
  margin: 6px 0 0;
  color: #9299a8;
  font-size: 10px;
  letter-spacing: 0;
}

.receipt-details {
  display: flex;
  flex-wrap: wrap;
  gap: 5px 14px;
}

.receipt-file-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-top: 8px;
  color: #8eaff7;
  font-size: 9px;
  text-decoration: none;
}

.receipt-file-link:hover {
  color: #c5d6ff;
  text-decoration: underline;
}

.receipt-review {
  display: flex;
  align-items: flex-end;
  flex-direction: column;
  gap: 11px;
}

.receipt-financials {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 7px 12px;
}

.receipt-status {
  padding: 4px 6px;
  border: 1px solid rgba(255, 255, 255, 0.18);
  color: #c1c6d0;
  font-size: 8px;
  font-weight: 700;
  letter-spacing: 0.08em;
}

.receipt-status-approved {
  border-color: rgba(110, 211, 159, 0.45);
  color: #8ee0b2;
}

.receipt-status-rejected {
  border-color: rgba(255, 126, 126, 0.45);
  color: #ff9a9a;
}

.receipt-status-pending {
  border-color: rgba(116, 163, 255, 0.45);
  color: #a9c2ff;
}

.receipt-tax {
  color: #9299a8;
  font-size: 9px;
  letter-spacing: 0;
}

.receipt-amount {
  font-size: 12px;
  font-weight: 650;
  letter-spacing: -0.025em;
}

.receipt-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

.receipt-action-button {
  min-height: 30px;
  padding: 0 8px;
  font-size: 8px;
}

.receipt-delete-button {
  width: 30px;
  justify-content: center;
  padding: 0;
  color: #ff9a9a;
}

.empty-activity {
  display: flex;
  min-height: 120px;
  align-items: center;
  gap: 17px;
  border-top: 1px solid rgba(255, 255, 255, 0.09);
}

.empty-mark {
  color: #74a3ff;
  font-size: 30px;
}

.empty-activity h3 {
  margin: 0;
  font-size: 13px;
  font-weight: 650;
}

.empty-activity p {
  margin: 6px 0 0;
  color: #9299a8;
  font-size: 11px;
  letter-spacing: 0;
}

.activity-footer,
.page-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  color: #727b8c;
  font-size: 8px;
  font-weight: 650;
  letter-spacing: 0.15em;
}

.activity-footer {
  min-height: 42px;
  border-top: 1px solid rgba(255, 255, 255, 0.09);
}

.page-footer {
  margin-top: 68px;
  padding-top: 16px;
  border-top: 1px solid rgba(255, 255, 255, 0.09);
}

@keyframes pulse {
  to {
    opacity: 0.35;
  }
}

@media (max-width: 760px) {
  .dashboard-content {
    width: min(100% - 36px, 600px);
  }

  .page-heading {
    align-items: start;
    flex-direction: column;
    gap: 14px;
    margin-bottom: 30px;
  }

  .overview-grid {
    grid-template-columns: 1fr 1fr;
    grid-template-rows: minmax(220px, auto) minmax(150px, auto) minmax(170px, auto);
  }

  .business-panel {
    grid-column: 1 / -1;
    grid-row: auto;
  }

  .action-card {
    grid-column: 1 / -1;
    min-height: 180px;
  }

  .member-form {
    grid-template-columns: 1fr 1fr;
  }

  .member-form-submit {
    grid-column: 1 / -1;
  }

  .team-row {
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 12px;
  }

  .member-identity,
  .member-actions {
    grid-column: 1 / -1;
  }

  .member-actions {
    justify-content: flex-start;
  }

  .receipt-form {
    grid-template-columns: 1fr 1fr;
  }

  .receipt-preview-layout {
    grid-template-columns: 1fr;
  }

  .receipt-photo-preview {
    position: static;
    min-height: 280px;
  }

  .receipt-row {
    grid-template-columns: 24px minmax(0, 1fr);
    gap: 10px;
  }

  .receipt-review {
    grid-column: 2;
    align-items: flex-start;
  }

  .receipt-financials {
    justify-content: flex-start;
  }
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

  .dashboard-content {
    width: calc(100% - 36px);
    padding-top: 38px;
  }

  .billing-modal-backdrop {
    padding: 12px;
  }

  .billing-modal {
    max-height: calc(100vh - 24px);
  }

  .billing-modal-footer {
    align-items: stretch;
    flex-direction: column-reverse;
  }

  .billing-modal-footer :deep(button) {
    width: 100%;
    justify-content: center;
  }

  .setup-form,
  .member-form,
  .receipt-form {
    grid-template-columns: 1fr;
  }

  .receipt-notes-field {
    grid-column: 1;
  }

  .setup-form > :deep(button),
  .member-form-submit :deep(button),
  .receipt-form-submit :deep(button) {
    width: 100%;
    justify-content: center;
  }

  .overview-grid {
    grid-template-columns: 1fr;
    grid-template-rows: auto;
  }

  .business-panel {
    min-height: 260px;
  }

  .metric-card {
    min-height: 160px;
  }

  .action-card {
    min-height: 190px;
  }

  .member-form-submit {
    grid-column: auto;
    align-items: stretch;
    flex-direction: column;
  }

  .receipt-heading-actions {
    align-items: flex-end;
    flex-direction: column-reverse;
    gap: 8px;
  }

  .receipt-url-field {
    grid-column: auto;
  }

  .receipt-form-submit {
    grid-column: auto;
    align-items: stretch;
    flex-direction: column;
  }

  .receipt-row {
    grid-template-columns: 20px minmax(0, 1fr);
    gap: 8px;
  }

  .receipt-amount {
    font-size: 10px;
  }

  .receipt-actions {
    flex-wrap: wrap;
  }

  .activity-footer,
  .page-footer {
    font-size: 7px;
  }
}
</style>
