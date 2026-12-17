// Kept outside the skate_ authentication namespace so logging out retains it.
export const COLOR_MODE_KEY = 'skatehub.color-mode'

export function readColorMode() {
  try {
    return localStorage.getItem(COLOR_MODE_KEY) === 'dark' ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}

export function writeColorMode(mode) {
  try {
    localStorage.setItem(COLOR_MODE_KEY, mode === 'dark' ? 'dark' : 'light')
  } catch {
    // Private or restricted browsers can still switch in memory.
  }
}

export const SOLID_MODE_KEY = 'skatehub.solid-mode'

export function readSolidMode() {
  try {
    const preference = localStorage.getItem(SOLID_MODE_KEY)
    if (preference === 'on' || preference === 'off') return preference === 'on'
  } catch {
    // Fall through to the system preference when storage is disabled.
  }
  return Boolean(window.matchMedia?.('(prefers-reduced-transparency: reduce)').matches)
}

export function writeSolidMode(solid) {
  try {
    localStorage.setItem(SOLID_MODE_KEY, solid ? 'on' : 'off')
  } catch {
    // Keep the switch functional for the current visit.
  }
}
