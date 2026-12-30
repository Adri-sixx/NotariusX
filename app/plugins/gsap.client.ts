import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'

declare global {
  interface Window {
    __nxScrollTriggers?: () => number
    __nxScrollRevealDebug?: () => {
      reducedMotion: boolean
      triggerCount: number
      triggers: Array<{
        start: unknown
        end: unknown
        progress: number
        isActive: boolean
        varsTrigger: unknown
      }>
    }
  }
}

let scrollTriggerRegistered = false

export default defineNuxtPlugin(() => {
  if (!scrollTriggerRegistered) {
    gsap.registerPlugin(ScrollTrigger)
    scrollTriggerRegistered = true
  }

  if (import.meta.dev) {
    window.__nxScrollTriggers = () => ScrollTrigger.getAll().length
    window.__nxScrollRevealDebug = () => ({
      reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      triggerCount: ScrollTrigger.getAll().length,
      triggers: ScrollTrigger.getAll().map(trigger => ({
        start: trigger.start,
        end: trigger.end,
        progress: trigger.progress,
        isActive: trigger.isActive,
        varsTrigger: trigger.vars.trigger
      }))
    })
  }

  return {
    provide: {
      gsap,
      ScrollTrigger
    }
  }
})
