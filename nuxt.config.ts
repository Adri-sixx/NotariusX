// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  modules: [
    '@nuxt/eslint',
    '@nuxt/ui',
    '@nuxtjs/supabase',
    'nuxt-charts'
  ],

  devtools: {
    enabled: true
  },

  css: ['~/assets/css/main.css'],

  ui: {
    eslint: {
      rules: {
        'no-unknown-classes': 'error',
        'no-conflicting-classes': 'error',
        'no-palette-colors': 'error'
      }
    }
  },

  runtimeConfig: {
    midtransServerKey: '',
    midtransIsProduction: false,
    openaiApiKey: '',
    openaiModel: 'gpt-4o-mini',
    sheetsWebhookUrl: '',
    sheetsWebhookToken: '',
    public: {
      midtransClientKey: ''
    }
  },

  // The authenticated dashboard needs Supabase configuration at runtime.
  routeRules: {
    '/': {
      prerender: false,
      headers: {
        'cache-control': 'public, max-age=0, must-revalidate'
      }
    },
    '/_nuxt/**': {
      headers: {
        'cache-control': 'public, max-age=31536000, immutable'
      }
    },
    '/**': {
      headers: {
        'cache-control': 'public, max-age=0, must-revalidate'
      }
    }
  },

  compatibilityDate: '2026-06-30',

  nitro: {
    preset: 'cloudflare_module',
    cloudflare: {
      deployConfig: true,
      wrangler: {
        name: 'notariusx'
      }
    }
  },

  eslint: {
    config: {
      stylistic: {
        commaDangle: 'never',
        braceStyle: '1tbs'
      }
    }
  },

  nuxtCharts: {
    global: true,
    include: ['LineChart']
  }
})
