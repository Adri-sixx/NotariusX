# Nuxt Starter Template

[![Nuxt UI](https://img.shields.io/badge/Made%20with-Nuxt%20UI-00DC82?logo=nuxt&labelColor=020420)](https://ui.nuxt.com)

Use this template to get started with [Nuxt UI](https://ui.nuxt.com) quickly.

- [Live demo](https://starter-template.nuxt.dev/)
- [Documentation](https://ui.nuxt.com/docs/getting-started/installation/nuxt)

<a href="https://starter-template.nuxt.dev/" target="_blank">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://ui.nuxt.com/assets/templates/nuxt/starter-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="https://ui.nuxt.com/assets/templates/nuxt/starter-light.png">
    <img alt="Nuxt Starter Template" src="https://ui.nuxt.com/assets/templates/nuxt/starter-light.png" width="830" height="466">
  </picture>
</a>

> The starter template for Vue is on https://github.com/nuxt-ui-templates/starter-vue.

## Quick Start

```bash [Terminal]
npm create nuxt@latest -- -t ui
```

## Deploy your own

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-name=starter&repository-url=https%3A%2F%2Fgithub.com%2Fnuxt-ui-templates%2Fstarter&demo-image=https%3A%2F%2Fui.nuxt.com%2Fassets%2Ftemplates%2Fnuxt%2Fstarter-dark.png&demo-url=https%3A%2F%2Fstarter-template.nuxt.dev%2F&demo-title=Nuxt%20Starter%20Template&demo-description=A%20minimal%20template%20to%20get%20started%20with%20Nuxt%20UI.)

## Setup

Make sure to install the dependencies:

```bash
pnpm install
```

## Development Server

Start the development server on `http://localhost:3000`:

```bash
pnpm dev
```

## Production

Build the application for production:

```bash
pnpm build
```

Locally preview production build:

```bash
pnpm preview
```

## Midtrans Billing Setup

Configure these server environment variables before enabling checkout:

```env
NUXT_MIDTRANS_SERVER_KEY=
NUXT_MIDTRANS_IS_PRODUCTION=false
NUXT_PUBLIC_MIDTRANS_CLIENT_KEY=
NUXT_SUPABASE_SECRET_KEY=
```

Apply the SQL migration in `supabase/migrations/20261210191600_add_midtrans_billing.sql`.
Set the Midtrans Payment Notification URL to
`https://<your-domain>/api/webhooks/midtrans`.
Checkout remains unavailable when the public Midtrans client key or server key is missing.

## Telegram Receipt Bot

Set the server-side `NUXT_TELEGRAM_BOT_TOKEN` environment variable for the
`@notariusx_receipt_bot` token. Configure the bot webhook URL as
`https://<your-domain>/api/webhooks/telegram`. The authenticated Dashboard's
Your Team card links to the bot and can check its connection status. Apply
`supabase/migrations/20261211204000_add_telegram_receipt_queue.sql` so receipt
photos can be stored in the processing queue, then apply
`supabase/migrations/20261211215000_grant_telegram_receipt_queue_access.sql`
to grant queue access only to `service_role`. The webhook uses
`NUXT_SUPABASE_SECRET_KEY` to insert queue entries. In Cloudflare, configure
`NUXT_PUBLIC_SUPABASE_URL`, `NUXT_PUBLIC_SUPABASE_KEY`, and
`NUXT_SUPABASE_SECRET_KEY` as Worker runtime variables/secrets; the legacy
`SUPABASE_SERVICE_ROLE_KEY` name is not a runtime-config override.
Unprefixed `SUPABASE_URL` and `SUPABASE_KEY` are not Cloudflare runtime-config
overrides either. `NUXT_PUBLIC_SUPABASE_KEY` is the publishable/anon key; the
queue requires the server-only `NUXT_SUPABASE_SECRET_KEY` because its table has
RLS enabled and no public insert policy. Telegram photos are stored in
`telegram_receipt_queue`; they do not write to `receipts` or `usage_logs` until
the processor is configured and can resolve a target workspace.

Set `NUXT_OPENAI_API_KEY` and optionally `NUXT_OPENAI_MODEL` (defaults to
`gpt-4o-mini`) to enable receipt parsing. Set `NUXT_TELEGRAM_PROCESS_SECRET`
and call `POST /api/telegram/process-receipts` with
`x-telegram-process-secret` to process queued photos. A caption can select a
workspace with `Workspace: <business name>` and a member with
`Member: <member name>` or `Sender: <member name>`. If neither hint is present,
the processor only runs when exactly one workspace exists. The processor marks
each queue row `processed` or `failed` and logs failures server-side.

Check out the [deployment documentation](https://nuxt.com/docs/getting-started/deployment) for more information.

## Renovate integration

Install [Renovate GitHub app](https://github.com/apps/renovate/installations/select_target) on your repository and you are good to go.
