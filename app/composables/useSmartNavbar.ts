import type { Ref } from 'vue'

export function useSmartNavbar(navbarRef: Ref<HTMLElement | null>) {
  let lastScrollY = 0
  let navbarHovered = false
  let topAreaHovered = false
  let finePointer = false
  let cleanups: Array<() => void> = []

  function setHidden(hidden: boolean) {
    if (navbarRef.value) {
      navbarRef.value.dataset.smartNavbarHidden = hidden ? 'true' : 'false'
    }
  }

  function updateNavbar() {
    if (!navbarRef.value) return

    const scrollY = window.scrollY

    if (scrollY <= 8 || (finePointer && (navbarHovered || topAreaHovered)) || scrollY <= 80) {
      setHidden(false)
    } else if (scrollY < lastScrollY) {
      setHidden(false)
    } else if (scrollY > lastScrollY) {
      setHidden(true)
    }

    lastScrollY = scrollY
  }

  onMounted(() => {
    const pointerMedia = window.matchMedia('(pointer: fine)')
    finePointer = pointerMedia.matches

    const onPointerChange = (event: MediaQueryListEvent) => {
      finePointer = event.matches
      updateNavbar()
    }

    const onScroll = () => updateNavbar()

    const onMouseMove = (event: MouseEvent) => {
      topAreaHovered = finePointer && event.clientY <= 16
      updateNavbar()
    }

    const onMouseEnter = () => {
      navbarHovered = true
      updateNavbar()
    }

    const onMouseLeave = () => {
      navbarHovered = false
      updateNavbar()
    }

    lastScrollY = window.scrollY
    setHidden(false)

    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('mousemove', onMouseMove, { passive: true })
    navbarRef.value?.addEventListener('mouseenter', onMouseEnter)
    navbarRef.value?.addEventListener('mouseleave', onMouseLeave)
    pointerMedia.addEventListener('change', onPointerChange)

    cleanups = [
      () => window.removeEventListener('scroll', onScroll),
      () => window.removeEventListener('mousemove', onMouseMove),
      () => navbarRef.value?.removeEventListener('mouseenter', onMouseEnter),
      () => navbarRef.value?.removeEventListener('mouseleave', onMouseLeave),
      () => pointerMedia.removeEventListener('change', onPointerChange)
    ]
  })

  onBeforeUnmount(() => {
    cleanups.forEach(cleanup => cleanup())
    cleanups = []
  })
}
