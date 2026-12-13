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
