import type { Ref } from 'vue'

export function useScrollReveal(rootRef?: Ref<HTMLElement | null>) {
  let revealObserver: IntersectionObserver | null = null
  let mutationObserver: MutationObserver | null = null
  let reducedMotionQuery: MediaQueryList | null = null
  let reducedMotionHandler: ((event: MediaQueryListEvent) => void) | null = null

  function applyReducedMotion(elements: HTMLElement[]) {
    elements.forEach(element => element.classList.add('is-scroll-visible'))
  }

  function revealElements() {
    if (!import.meta.client) {
      return
    }

    const root = rootRef?.value ?? document
    const elements = Array.from(
      root instanceof HTMLElement
        ? root.querySelectorAll<HTMLElement>('[data-scroll-reveal]')
        : root.querySelectorAll<HTMLElement>('[data-scroll-reveal]')
    )

    if (!elements.length) {
      return
    }

    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
    reducedMotionQuery = prefersReducedMotion

    if (prefersReducedMotion.matches) {
      applyReducedMotion(elements)
      return
    }

    revealObserver?.disconnect()
    revealObserver = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) {
          return
        }

        const element = entry.target as HTMLElement
        element.classList.add('is-scroll-visible')
        revealObserver?.unobserve(element)
      })
    }, {
      threshold: 0.1,
      rootMargin: '0px 0px -40px 0px'
    })

    elements.forEach((element, index) => {
      element.style.setProperty('--scroll-reveal-delay', `${Math.min(index * 60, 240)}ms`)

      if (element.classList.contains('is-scroll-visible')) {
        return
      }

      revealObserver?.observe(element)
    })

    requestAnimationFrame(() => {
      elements.forEach((element) => {
        if (element.classList.contains('is-scroll-visible')) {
          return
        }

        const rect = element.getBoundingClientRect()
        if (rect.top < window.innerHeight - 40 && rect.bottom > 0) {
          element.classList.add('is-scroll-visible')
        }
      })
    })

    for (const delay of [100, 500]) {
      window.setTimeout(() => {
        elements.forEach((element) => {
          if (element.classList.contains('is-scroll-visible')) {
            return
          }

          const rect = element.getBoundingClientRect()
          if (rect.top < window.innerHeight - 40 && rect.bottom > 0) {
            element.classList.add('is-scroll-visible')
          }
        })
      }, delay)
    }
  }

  function setupMutationObserver() {
    if (!import.meta.client) {
      return
    }

    const root = rootRef?.value
    if (!root) {
      return
    }

    mutationObserver?.disconnect()
    mutationObserver = new MutationObserver(() => {
      void nextTick(revealElements)
    })
    mutationObserver.observe(root, {
      childList: true,
      subtree: true
    })
  }

  function setupReducedMotionListener() {
    if (!import.meta.client) {
      return
    }

    reducedMotionQuery?.removeEventListener('change', reducedMotionHandler!)
    reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
    reducedMotionHandler = (event) => {
      if (event.matches) {
        const root = rootRef?.value ?? document
        const elements = Array.from(root.querySelectorAll<HTMLElement>('[data-scroll-reveal]'))
        applyReducedMotion(elements)
        revealObserver?.disconnect()
      } else {
        revealElements()
      }
    }
    reducedMotionQuery.addEventListener('change', reducedMotionHandler)
  }

  async function refreshScrollReveal() {
    if (!import.meta.client) {
      return
    }

    await nextTick()
    revealElements()
  }

  onMounted(async () => {
    await nextTick()
    revealElements()
    setupMutationObserver()
    setupReducedMotionListener()
  })

  onBeforeUnmount(() => {
    revealObserver?.disconnect()
    mutationObserver?.disconnect()
    if (reducedMotionQuery && reducedMotionHandler) {
      reducedMotionQuery.removeEventListener('change', reducedMotionHandler)
    }
    reducedMotionHandler = null
    reducedMotionQuery = null
  })

  return {
    refreshScrollReveal
  }
}
