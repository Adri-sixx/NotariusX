<script setup lang="ts">
/* eslint-disable better-tailwindcss/no-unknown-classes */
const supabase = useSupabaseClient()
const pending = ref(false)
const showPassword = ref(false)
const message = ref('')
const messageType = ref<'error' | 'success'>('error')

const state = reactive({
  password: '',
  confirmPassword: ''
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
  title: 'Reset Password | NotariusX',
  description: 'Create a new password for your NotariusX account.'
})

async function submitReset() {
  message.value = ''

  if (!state.password || !state.confirmPassword) {
    messageType.value = 'error'
    message.value = 'Enter and confirm your new password.'
    return
  }

  if (state.password !== state.confirmPassword) {
    messageType.value = 'error'
    message.value = 'Your passwords do not match.'
    return
  }

  pending.value = true

  try {
    const { error } = await supabase.auth.updateUser({
      password: state.password
    })

    if (error) {
      throw error
    }

    messageType.value = 'success'
    message.value = 'Your password has been updated. Redirecting to your dashboard...'
    await navigateTo('/')
  } catch (error) {
    messageType.value = 'error'
    message.value = error instanceof Error
      ? error.message
      : 'Unable to update your password. Please try again.'
  } finally {
    pending.value = false
  }
}
</script>

<template>
  <div class="auth-page">
    <div class="auth-glow auth-glow--top" />
    <div class="auth-glow auth-glow--bottom" />

    <div class="auth-layout">
      <section class="auth-intro">
        <NuxtLink
          to="/"
          class="brand-lockup"
          aria-label="NotariusX home"
        >
          <span class="brand-mark">N</span>
          <span class="brand-name">Notarius<span>X</span></span>
        </NuxtLink>

        <div class="intro-copy">
          <p class="eyebrow">
            SECURE ACCESS, FULL CONTROL
          </p>
          <h1>
            Get back<br>
            to work <span>securely.</span>
          </h1>
          <p class="intro-description">
            Update your password to securely access your workspace again.
          </p>
        </div>

        <div class="intro-footer">
          <span class="status-dot" />
          <span>Your workspace is ready when you are.</span>
        </div>
      </section>

      <section
        class="auth-panel"
        aria-labelledby="reset-title"
      >
        <UCard class="auth-card">
          <div class="card-content">
            <div class="card-heading">
              <p class="eyebrow">
                ACCOUNT RECOVERY
              </p>
              <h2 id="reset-title">
                Create a new password
              </h2>
              <p class="card-description">
                Choose a new password to secure your account.
              </p>
            </div>

            <UForm
              :state="state"
              class="auth-form"
              @submit="submitReset"
            >
              <UFormField
                label="New password"
                name="password"
                required
              >
                <UInput
                  v-model="state.password"
                  class="auth-input"
                  :type="showPassword ? 'text' : 'password'"
                  placeholder="Enter a new password"
                  autocomplete="new-password"
                  icon="i-lucide-lock-keyhole"
                  required
                >
                  <template #trailing>
                    <button
                      type="button"
                      class="password-toggle"
                      :aria-label="showPassword ? 'Hide password' : 'Show password'"
                      :aria-pressed="showPassword"
                      @click="showPassword = !showPassword"
                    >
                      <UIcon :name="showPassword ? 'i-lucide-eye-off' : 'i-lucide-eye'" />
                    </button>
                  </template>
                </UInput>
              </UFormField>

              <UFormField
                label="Confirm password"
                name="confirmPassword"
                required
              >
                <UInput
                  v-model="state.confirmPassword"
                  class="auth-input"
                  :type="showPassword ? 'text' : 'password'"
                  placeholder="Re-enter your new password"
                  autocomplete="new-password"
                  icon="i-lucide-lock-keyhole"
                  required
                />
              </UFormField>

              <p
                v-if="message"
                class="form-message"
                :class="messageType === 'success' ? 'form-message--success' : 'form-message--error'"
                role="status"
              >
                {{ message }}
              </p>

              <UButton
                type="submit"
                class="submit-button"
                color="neutral"
                :loading="pending"
                :disabled="pending"
                trailing-icon="i-lucide-arrow-up-right"
                block
              >
                Update password
              </UButton>
            </UForm>

            <div class="auth-switch">
              <NuxtLink to="/login">
                Back to sign in
              </NuxtLink>
            </div>

            <div class="card-legal">
              Password reset links can only be used for your account.
            </div>
          </div>
        </UCard>
      </section>
    </div>
  </div>
</template>

<style scoped>
.auth-page {
  --auth-bg: #080a0f;
  --auth-surface: #10131b;
  --auth-border: rgba(255, 255, 255, 0.09);
  --auth-muted: #9299a8;
  position: relative;
  display: flex;
  min-height: 100vh;
  overflow: hidden;
  align-items: center;
  justify-content: center;
  padding: 48px;
  background:
    radial-gradient(ellipse at 74% 48%, rgba(32, 71, 145, 0.12), transparent 35%),
    var(--auth-bg);
  color: #f5f7fb;
  font-family: Inter, "Helvetica Neue", Arial, sans-serif;
  letter-spacing: -0.02em;
}

.auth-glow {
  position: absolute;
  z-index: 0;
  width: 360px;
  height: 360px;
  border-radius: 9999px;
  background: #245cd4;
  filter: blur(150px);
  opacity: 0.11;
  pointer-events: none;
}

.auth-glow--top {
  top: -260px;
  right: 12%;
}

.auth-glow--bottom {
  bottom: -300px;
  left: 18%;
  opacity: 0.07;
}

.auth-layout {
  position: relative;
  z-index: 1;
  display: grid;
  width: min(100%, 1120px);
  min-height: 640px;
  grid-template-columns: 1fr 0.92fr;
  align-items: center;
  gap: clamp(56px, 9vw, 128px);
}

.auth-intro {
  display: flex;
  min-height: 570px;
  flex-direction: column;
  justify-content: space-between;
  padding: 12px 0;
}

.brand-lockup {
  display: inline-flex;
  width: fit-content;
  align-items: center;
  gap: 11px;
  color: #f5f7fb;
  text-decoration: none;
}

.brand-mark {
  display: grid;
  width: 30px;
  height: 30px;
  place-items: center;
  border: 1px solid rgba(255, 255, 255, 0.2);
  border-radius: 0;
  background: #10131b;
  color: #dce8ff;
  font-size: 14px;
  font-weight: 800;
}

.brand-name {
  font-size: 13px;
  font-weight: 800;
  letter-spacing: -0.04em;
}

.brand-name span {
  color: #74a3ff;
}

.intro-copy h1 span {
  color: #8eaff7;
}

.intro-copy {
  max-width: 470px;
  margin-top: 40px;
}

.eyebrow {
  margin: 0 0 20px;
  color: #8caef3;
  font-size: 10px;
  font-weight: 650;
  letter-spacing: 0.19em;
}

.intro-copy h1 {
  margin: 0;
  font-size: clamp(46px, 5.3vw, 72px);
  font-weight: 520;
  line-height: 1.04;
  letter-spacing: -0.075em;
}

.intro-description {
  max-width: 360px;
  margin: 24px 0 0;
  color: #9da4b2;
  font-size: 15px;
  line-height: 1.8;
  letter-spacing: -0.015em;
}

.intro-footer {
  display: flex;
  align-items: center;
  gap: 10px;
  color: #858d9d;
  font-size: 12px;
  letter-spacing: 0;
}

.status-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #7d9fff;
  box-shadow: 0 0 12px rgba(104, 147, 255, 0.75);
}

.auth-panel {
  width: 100%;
  max-width: 440px;
  justify-self: end;
}

.auth-page :deep(button),
.auth-page :deep([role="button"]),
.auth-page :deep(a) {
  border-radius: 0;
}

.auth-card {
  overflow: hidden;
  border: 1px solid var(--auth-border);
  border-radius: 0;
  background: #10131b;
  box-shadow: none;
}

.card-content {
  padding: 12px 8px 4px;
}

.card-heading {
  margin-bottom: 32px;
}

.card-heading .eyebrow {
  margin-bottom: 14px;
  font-size: 9px;
}

.card-heading h2 {
  margin: 0;
  color: #f5f7fb;
  font-size: 30px;
  font-weight: 550;
  letter-spacing: -0.06em;
}

.card-description {
  margin: 9px 0 0;
  color: var(--auth-muted);
  font-size: 13px;
  letter-spacing: 0;
}

.auth-form {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.auth-form :deep(label) {
  color: #d6dae3;
  font-size: 12px;
  font-weight: 500;
  letter-spacing: 0;
}

.auth-input {
  width: 100%;
  margin-top: 8px;
  border-radius: 0;
}

.auth-input :deep(input),
.auth-input :deep([data-slot="root"]) {
  min-height: 46px;
  border-radius: 0;
  border-color: rgba(255, 255, 255, 0.1);
  background: rgba(5, 7, 11, 0.7);
  color: #f3f5f9;
  font-size: 13px;
  letter-spacing: 0;
}

.auth-input :deep(input::placeholder) {
  color: #656d7b;
}

.auth-input :deep(input:focus) {
  border-color: rgba(107, 151, 255, 0.72);
  box-shadow: 0 0 0 3px rgba(61, 110, 221, 0.12);
}

.auth-input :deep([data-slot="leading"]) {
  color: #727d91;
}

.auth-input :deep([data-slot="trailing"]) {
  padding-inline-end: 8px;
}

.password-toggle {
  display: grid;
  width: 28px;
  height: 28px;
  place-items: center;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: #8792a5;
  cursor: pointer;
}

.password-toggle:hover {
  color: #dce8ff;
}

.form-message {
  margin: -4px 0 0;
  font-size: 12px;
  line-height: 1.6;
  letter-spacing: 0;
}

.form-message--error {
  color: #ff9a9a;
}

.form-message--success {
  color: #8ee0b0;
}

.submit-button {
  min-height: 47px;
  margin-top: 2px;
  border: 0;
  border-radius: 0;
  background: #e9efff;
  color: #111827;
  font-size: 13px;
  font-weight: 650;
  letter-spacing: 0;
  transition: background 160ms ease, transform 160ms ease;
}

.submit-button:hover {
  background: #fff;
  transform: translateY(-1px);
}

.auth-switch {
  display: flex;
  align-items: center;
  justify-content: center;
  margin-top: 24px;
  font-size: 12px;
  letter-spacing: 0;
}

.auth-switch a {
  color: #a9c2ff;
  text-decoration: none;
}

.auth-switch a:hover {
  color: #dce8ff;
}

.card-legal {
  margin-top: 32px;
  padding-top: 20px;
  border-top: 1px solid rgba(255, 255, 255, 0.07);
  color: #697180;
  font-size: 10px;
  line-height: 1.7;
  text-align: center;
  letter-spacing: 0;
}

@media (max-width: 800px) {
  .auth-page {
    padding: 32px 24px;
  }

  .auth-layout {
    max-width: 440px;
    min-height: auto;
    grid-template-columns: 1fr;
    gap: 38px;
  }

  .auth-intro {
    min-height: auto;
    gap: 40px;
    padding: 0;
  }

  .intro-copy {
    margin-top: 0;
  }

  .intro-copy h1 {
    font-size: clamp(42px, 10vw, 58px);
  }

  .intro-description,
  .intro-footer {
    display: none;
  }

  .auth-panel {
    max-width: none;
  }
}

@media (max-width: 480px) {
  .auth-page {
    padding: 26px 18px;
  }

  .auth-layout {
    gap: 28px;
  }

  .intro-copy .eyebrow {
    margin-bottom: 12px;
  }

  .intro-copy h1 {
    font-size: 42px;
  }

  .card-content {
    padding: 8px 2px 2px;
  }
}
</style>
