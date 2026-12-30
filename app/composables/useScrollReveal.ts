import type { Ref } from 'vue'

export function useScrollReveal(rootRef: Ref<HTMLElement | null>) {
  const nuxtApp = useNuxtApp()
  const gsap = nuxtApp.$gsap
  const scrollTrigger = nuxtApp.$ScrollTrigger

  let context: ReturnType<typeof gsap.context> | null = null

  function initScrollReveal() {
    if (!import.meta.client || !gsap || !rootRef.value) {
      return
    }

    context?.revert()

    context = gsap.context(() => {
      const targets = gsap.utils.toArray<HTMLElement>(
        '[data-scroll-reveal]',
        rootRef.value as HTMLElement
      )

      if (!targets.length) {
        return
      }

      const media = gsap.matchMedia()

      media.add('(prefers-reduced-motion: reduce)', () => {
        gsap.set(targets, {
          clearProps: 'transform,opacity',
          opacity: 1,
          y: 0
        })
      })

      media.add('(prefers-reduced-motion: no-preference)', () => {
        targets.forEach((trigger, index) => {
          gsap.fromTo(
            trigger,
            { opacity: 0, y: 28 },
            {
              opacity: 1,
              y: 0,
              duration: 0.6,
              delay: index * 0.06,
              ease: 'power2.out',
              overwrite: 'auto',
              clearProps: 'transform,opacity',
              scrollTrigger: {
                trigger,
                start: 'top 92%',
                once: true
              }
            }
          )
        })
      })
    }, rootRef.value)

    void refreshScrollTrigger()
  }

  async function refreshScrollTrigger() {
    if (!import.meta.client || !scrollTrigger) {
      return
    }

    await nextTick()
    scrollTrigger.refresh()
  }

  function revertScrollReveal() {
    context?.revert()
    context = null
  }

  onMounted(async () => {
    await nextTick()
    initScrollReveal()
  })

  onBeforeUnmount(revertScrollReveal)

  return {
    initScrollReveal,
    refreshScrollTrigger,
    revertScrollReveal
  }
}
