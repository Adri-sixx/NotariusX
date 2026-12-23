<script setup lang="ts">
/* eslint-disable better-tailwindcss/no-unknown-classes */
const colorMode = useColorMode()
const supabase = useSupabaseClient()
colorMode.preference = 'dark'

async function signOutFromFallback() {
  try {
    await supabase.auth.signOut()
  } finally {
    window.location.assign('/login')
  }
}

function reloadApp() {
  window.location.reload()
}
</script>

<template>
  <UApp>
    <NuxtErrorBoundary>
      <NuxtPage />
      <template #error="{ error }">
        <main class="fallback-page">
          <section
            class="fallback-card"
            role="alert"
          >
            <p class="fallback-eyebrow">
              NOTARIUSX / LOAD ERROR
            </p>
            <h1>Unable to load this page.</h1>
            <p>
              A cached application file may be outdated. Reload the app or sign out
              to continue.
            </p>
            <p
              v-if="error"
              class="fallback-detail"
            >
              {{ error.message }}
            </p>
            <div class="fallback-actions">
              <button
                type="button"
                @click="reloadApp"
              >
                Reload app
              </button>
              <button
                type="button"
                @click="signOutFromFallback"
              >
                Sign out
              </button>
            </div>
          </section>
        </main>
      </template>
    </NuxtErrorBoundary>
  </UApp>
</template>

<style scoped>
.fallback-page {
  min-height: 100vh;
  display: grid;
  place-items: center;
  padding: 24px;
  background: #080a0f;
  color: #f5f7fb;
  font-family: Inter, "Helvetica Neue", Arial, sans-serif;
}

.fallback-card {
  width: min(100%, 520px);
  padding: 32px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: #10131b;
}

.fallback-eyebrow {
  margin: 0 0 12px;
  color: #8caef3;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.16em;
}

.fallback-card h1 {
  margin: 0 0 12px;
  font-size: 32px;
  letter-spacing: -0.05em;
}

.fallback-card p {
  margin: 0;
  color: #aab1bf;
  font-size: 13px;
  line-height: 1.6;
}

.fallback-card .fallback-detail {
  margin-top: 12px;
  color: #ef9a9a;
  font-size: 11px;
}

.fallback-actions {
  display: flex;
  gap: 10px;
  margin-top: 24px;
}

.fallback-actions button {
  min-height: 38px;
  padding: 0 14px;
  border: 1px solid rgba(255, 255, 255, 0.16);
  background: transparent;
  color: #f5f7fb;
  font: inherit;
  font-size: 11px;
  font-weight: 650;
  cursor: pointer;
}

.fallback-actions button:hover {
  background: rgba(255, 255, 255, 0.08);
}
</style>
