import { nextTick } from 'vue'

export function focusContent(element, scroll = true) {
  if (!element?.isConnected) return
  if (element.tabIndex < 0) element.setAttribute('tabindex', '-1')
  const header = document.querySelector('.topbar')?.getBoundingClientRect()
  element.style.scrollMarginTop = Math.round((header?.bottom || 0) + 20) + 'px'
  element.focus({ preventScroll: true })
  if (scroll) element.scrollIntoView({ block: 'start', behavior: 'instant' })
}

// RouterView can finish after navigation; home also inserts several asynchronous
// lists above the target. A new user action always takes priority over late data.
let pending = null
export function cancelPageFocus() {
  pending?.()
  pending = null
}

function whenReady(findTarget, apply) {
  const run = () => {
    if (document.querySelector('dialog[open]')) return cancelPageFocus()
    const target = findTarget()
    if (!target) return
    cancelPageFocus()
    apply(target)
  }
  const observer = new MutationObserver(run)
  const inputs = ['wheel', 'touchstart', 'pointerdown', 'keydown']
  for (const input of inputs) window.addEventListener(input, cancelPageFocus, { passive: true })
  const timeout = window.setTimeout(cancelPageFocus, 30000)
  pending = () => {
    window.clearTimeout(timeout)
    observer.disconnect()
    for (const input of inputs) window.removeEventListener(input, cancelPageFocus)
  }
  observer.observe(document.querySelector('.main-container') || document.body, {
    childList: true, subtree: true, attributes: true, attributeFilter: ['data-anchors-ready', 'data-route-path']
  })
  run()
}

function currentPage(path) {
  return [...document.querySelectorAll('[data-route-path]')].find(el => el.dataset.routePath === path)
}

export async function focusRoute(to, from, savedPosition) {
  cancelPageFocus()
  const home = to.path === '/'
  const auth = to.path === '/login' || to.path === '/register'
  if (to.hash === '#home-search' || document.querySelector('dialog[open]')) return false
  if (savedPosition && !home && !auth) return savedPosition
  // A direct load starts at the top without moving keyboard focus past navigation.
  if (from.matched?.length === 0 && !to.hash) return { left: 0, top: 0 }
  // The skate page focuses the actual loaded tab or item, not its overview.
  if (to.path === '/skate' && !to.hash) return false
  if (!home && to.path === from.path && !to.hash) return false
  await nextTick()
  if (to.hash) {
    let id
    try { id = decodeURIComponent(to.hash.slice(1)) } catch { return false }
    whenReady(() => {
      const page = currentPage(to.path)
      if (!page || (home && page.dataset.anchorsReady !== 'true')) return null
      const target = document.getElementById(id)
      return page.contains(target) ? target : null
    }, element => focusContent(element))
    return false
  }
  if (savedPosition && home) {
    whenReady(() => currentPage('/')?.dataset.anchorsReady === 'true' && currentPage('/'), page => {
      window.scrollTo(savedPosition)
      // On return, the next Tab should continue in the list just visited.
      const link = [...page.querySelectorAll('a[href]')].find(el => el.getAttribute('href') === from.fullPath)
      if (link) focusContent(link, false)
    })
    return false
  }
  whenReady(() => currentPage(to.path)?.querySelector(home ? '#home-title' : 'h1, h2, h3'),
    element => focusContent(element, false))
  return { left: 0, top: 0 }
}
