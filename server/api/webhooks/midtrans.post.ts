import { serverSupabaseServiceRole } from '#supabase/server'
import type { BillingDatabase } from '../../utils/billing-database'

type MidtransNotification = {
  order_id?: unknown
  status_code?: unknown
  gross_amount?: unknown
  signature_key?: unknown
  transaction_status?: unknown
  transaction_id?: unknown
  payment_type?: unknown
  fraud_status?: unknown
  settlement_time?: unknown
  currency?: unknown
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

function signaturesMatch(supplied: string, expected: string) {
  if (supplied.length !== expected.length) {
    return false
  }

  let mismatch = 0

  for (let index = 0; index < expected.length; index += 1) {
    mismatch |= supplied.charCodeAt(index) ^ expected.charCodeAt(index)
  }

  return mismatch === 0
}

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)

  if (!config.midtransServerKey) {
    throw createError({
      statusCode: 503,
      statusMessage: 'Midtrans webhook verification is not configured.'
    })
  }

  const notification = await readBody<MidtransNotification>(event)
  const orderId = notification?.order_id
  const statusCode = notification?.status_code
  const grossAmount = notification?.gross_amount
  const signature = notification?.signature_key
  const transactionStatus = notification?.transaction_status

  if (
    !isNonEmptyString(orderId)
    || (typeof statusCode !== 'string' && typeof statusCode !== 'number')
    || (typeof grossAmount !== 'string' && typeof grossAmount !== 'number')
    || !isNonEmptyString(signature)
    || !isNonEmptyString(transactionStatus)
  ) {
    throw createError({
      statusCode: 400,
      statusMessage: 'The Midtrans notification payload is incomplete.'
    })
  }

  const normalizedStatusCode = String(statusCode)
  const normalizedGrossAmount = String(grossAmount)
  const signaturePayload = new TextEncoder().encode(
    `${orderId}${normalizedStatusCode}${normalizedGrossAmount}${config.midtransServerKey}`
  )
  const signatureDigest = await crypto.subtle.digest('SHA-512', signaturePayload)
  const expectedSignature = Array.from(new Uint8Array(signatureDigest), byte =>
    byte.toString(16).padStart(2, '0')
  ).join('')

  if (
    !/^[\da-f]{128}$/i.test(signature)
    || !signaturesMatch(signature.toLowerCase(), expectedSignature)
  ) {
    throw createError({
      statusCode: 401,
      statusMessage: 'The Midtrans notification signature is invalid.'
    })
  }

  const supabase = serverSupabaseServiceRole<BillingDatabase>(event)
  const { data: billingTransaction, error: transactionLookupError } = await supabase
    .from('billing_transactions')
    .select('workspace_id, midtrans_order_id, plan_tier, amount, status, fraud_status')
    .eq('midtrans_order_id', orderId)
    .maybeSingle()

  if (transactionLookupError) {
    throw createError({
      statusCode: 500,
      statusMessage: transactionLookupError.message
    })
  }

  if (!billingTransaction) {
    throw createError({
      statusCode: 404,
      statusMessage: 'The billing transaction was not found.'
    })
  }

  if (
    !Number.isFinite(Number(normalizedGrossAmount))
    || Number(normalizedGrossAmount) !== Number(billingTransaction.amount)
    || (isNonEmptyString(notification.currency) && notification.currency !== 'IDR')
  ) {
    throw createError({
      statusCode: 400,
      statusMessage: 'The Midtrans notification amount or currency does not match the order.'
    })
  }

  const normalizedTransactionStatus = transactionStatus.toLowerCase()
  const fraudStatus = isNonEmptyString(notification.fraud_status)
    ? notification.fraud_status.toLowerCase()
    : null
  const isPaid = normalizedTransactionStatus === 'settlement'
    || (normalizedTransactionStatus === 'capture' && fraudStatus === 'accept')
  const wasPaid = billingTransaction.status === 'settlement'
    || (billingTransaction.status === 'capture' && billingTransaction.fraud_status === 'accept')

  if (wasPaid && !isPaid) {
    return { received: true }
  }

  const persistedStatus = billingTransaction.status === 'settlement' && normalizedTransactionStatus === 'capture'
    ? 'settlement'
    : normalizedTransactionStatus
  const { error: transactionUpdateError } = await supabase
    .from('billing_transactions')
    .update({
      status: persistedStatus,
      midtrans_transaction_id: isNonEmptyString(notification.transaction_id)
        ? notification.transaction_id
        : null,
      payment_type: isNonEmptyString(notification.payment_type)
        ? notification.payment_type
        : null,
      fraud_status: fraudStatus,
      settlement_time: isNonEmptyString(notification.settlement_time)
        ? notification.settlement_time
        : null,
      updated_at: new Date().toISOString()
    })
    .eq('midtrans_order_id', orderId)

  if (transactionUpdateError) {
    throw createError({
      statusCode: 500,
      statusMessage: transactionUpdateError.message
    })
  }

  if (isPaid) {
    const { error: workspaceUpdateError } = await supabase
      .from('workspaces')
      .update({
        subscription_status: 'active',
        plan_tier: billingTransaction.plan_tier,
        midtrans_order_id: billingTransaction.midtrans_order_id
      })
      .eq('id', billingTransaction.workspace_id)

    if (workspaceUpdateError) {
      throw createError({
        statusCode: 500,
        statusMessage: workspaceUpdateError.message
      })
    }
  }

  return { received: true }
})
