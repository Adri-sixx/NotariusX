import { serverSupabaseServiceRole, serverSupabaseUser } from '#supabase/server'
import { BILLING_PLANS, isBillingPlanTier } from '../../../../shared/billing-plans'
import type { BillingDatabase } from '../../../utils/billing-database'

type SnapTokenResponse = {
  token?: string
}

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)

  if (!config.midtransServerKey || !config.public.midtransClientKey) {
    throw createError({
      statusCode: 503,
      statusMessage: 'Midtrans checkout is not configured.'
    })
  }

  const user = await serverSupabaseUser(event)

  if (typeof user?.sub !== 'string') {
    throw createError({
      statusCode: 401,
      statusMessage: 'Sign in to start a checkout.'
    })
  }

  const body = await readBody<{ plan_tier?: unknown }>(event)

  if (!isBillingPlanTier(body?.plan_tier)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Choose a valid subscription plan.'
    })
  }

  const plan = BILLING_PLANS[body.plan_tier]
  const supabase = serverSupabaseServiceRole<BillingDatabase>(event)
  const { data: workspace, error: workspaceError } = await supabase
    .from('workspaces')
    .select('id, business_name, owner_id')
    .eq('owner_id', user.sub)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (workspaceError) {
    throw createError({
      statusCode: 500,
      statusMessage: workspaceError.message
    })
  }

  if (!workspace) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Create a workspace before choosing a plan.'
    })
  }

  const orderId = `NX-${crypto.randomUUID()}`
  const { error: insertError } = await supabase
    .from('billing_transactions')
    .insert({
      workspace_id: workspace.id,
      midtrans_order_id: orderId,
      plan_tier: body.plan_tier,
      amount: plan.amount,
      currency: plan.currency,
      status: 'pending'
    })

  if (insertError) {
    throw createError({
      statusCode: 500,
      statusMessage: insertError.message
    })
  }

  const { error: workspaceUpdateError } = await supabase
    .from('workspaces')
    .update({ midtrans_order_id: orderId })
    .eq('id', workspace.id)

  if (workspaceUpdateError) {
    const { error: transactionUpdateError } = await supabase
      .from('billing_transactions')
      .update({ status: 'failed', updated_at: new Date().toISOString() })
      .eq('midtrans_order_id', orderId)

    if (transactionUpdateError) {
      throw createError({
        statusCode: 500,
        statusMessage: transactionUpdateError.message
      })
    }

    throw createError({
      statusCode: 500,
      statusMessage: workspaceUpdateError.message
    })
  }

  const isProduction = String(config.midtransIsProduction).toLowerCase() === 'true'
  const snapBaseUrl = isProduction
    ? 'https://app.midtrans.com'
    : 'https://app.sandbox.midtrans.com'
  let snapResponse: SnapTokenResponse

  try {
    snapResponse = await $fetch<SnapTokenResponse>(`${snapBaseUrl}/snap/v1/transactions`, {
      method: 'POST',
      headers: {
        'Accept': 'application/json',
        'Authorization': `Basic ${btoa(`${config.midtransServerKey}:`)}`,
        'Content-Type': 'application/json'
      },
      body: {
        transaction_details: {
          order_id: orderId,
          gross_amount: plan.amount
        },
        item_details: [
          {
            id: body.plan_tier,
            price: plan.amount,
            quantity: 1,
            name: `${plan.name} Plan - Monthly`
          }
        ],
        customer_details: {
          first_name: workspace.business_name,
          ...(typeof user.email === 'string' ? { email: user.email } : {})
        }
      },
      timeout: 15000
    })
  } catch {
    const { error: updateError } = await supabase
      .from('billing_transactions')
      .update({ status: 'failed', updated_at: new Date().toISOString() })
      .eq('midtrans_order_id', orderId)

    if (updateError) {
      throw createError({
        statusCode: 500,
        statusMessage: updateError.message
      })
    }

    throw createError({
      statusCode: 502,
      statusMessage: 'Midtrans could not create a checkout session.'
    })
  }

  if (typeof snapResponse.token !== 'string' || !snapResponse.token) {
    const { error: updateError } = await supabase
      .from('billing_transactions')
      .update({ status: 'failed', updated_at: new Date().toISOString() })
      .eq('midtrans_order_id', orderId)

    if (updateError) {
      throw createError({
        statusCode: 500,
        statusMessage: updateError.message
      })
    }

    throw createError({
      statusCode: 502,
      statusMessage: 'Midtrans returned an invalid checkout token.'
    })
  }

  const { error: tokenUpdateError } = await supabase
    .from('billing_transactions')
    .update({
      snap_token: snapResponse.token,
      updated_at: new Date().toISOString()
    })
    .eq('midtrans_order_id', orderId)

  if (tokenUpdateError) {
    throw createError({
      statusCode: 500,
      statusMessage: tokenUpdateError.message
    })
  }

  return {
    order_id: orderId,
    token: snapResponse.token,
    plan_tier: body.plan_tier,
    snap_script_url: `${snapBaseUrl}/snap/snap.js`
  }
})
