import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'

declare global {
  interface Window {
    __nxScrollTriggers?: () => number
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
  }

  return {
    provide: {
      gsap,
      ScrollTrigger
    }
  }
})
