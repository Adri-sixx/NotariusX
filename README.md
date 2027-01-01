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

## Receipt Ingestion

Set `NUXT_OPENAI_API_KEY` and optionally `NUXT_OPENAI_MODEL` (defaults to
`gpt-4o-mini`) to enable receipt parsing. Authenticated clients can call
`POST /api/receipts/ingest` with multipart form data containing an `image`
(or `file`) field. JPEG, PNG, and WebP uploads are accepted up to 20 MB.

An optional `caption` field can select a workspace with
`Workspace: <business name>` and a member with `Member: <member name>` or
`Sender: <member name>`. If neither hint is present, ingestion only runs when
exactly one workspace exists. The endpoint parses the image with OpenAI and
writes the receipt and monthly usage update directly to Supabase.

## Cloudflare Workers deployment

This project uses the Nuxt Nitro `cloudflare_module` preset. A production build
generates `.output/server/wrangler.json`.

Configure Cloudflare Workers Builds with:

- **Build command:** `pnpm build`
- **Deploy command:** `pnpm deploy`

`pnpm deploy` builds the application first and deploys the generated
`.output/server/wrangler.json` explicitly. Do not set a deploy command that
only runs `npx wrangler deploy` in the dashboard; that can reuse a stale
`.wrangler/deploy/config.json` from a previous deployment.

The generated `.output` directory and local `.wrangler` state are ignored by Git.

## Renovate integration

Install [Renovate GitHub app](https://github.com/apps/renovate/installations/select_target) on your repository and you are good to go.
