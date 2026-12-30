/** Keyboard shortcuts: a key presses the visible button that names it in data-key. */
export function listenForKeys() {
  let tabbing = false // Someone moving between buttons with Tab or arrows uses Space to press the focused one.
  const press = () => { tabbing = false }
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Tab' || e.key.startsWith('Arrow')) { tabbing = true; return }
    const at = e.target as HTMLElement
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || document.querySelector('dialog[open]') || at.closest('input:not([type=checkbox]),select,textarea')) return
    if (e.key === ' ' && tabbing && at.closest('button,a,summary,input')) return
    const name = e.key === ' ' ? 'space' : e.key.toLowerCase()
    const button = [...document.querySelectorAll<HTMLButtonElement>('main [data-key]')].find(b => b.dataset.key === name && !b.disabled && b.offsetParent)
    if (!button) return
    e.preventDefault()
    if (document.activeElement !== button) (document.activeElement as HTMLElement | null)?.blur() // So Space doesn't also press the last button clicked.
    button.click()
  }
  addEventListener('pointerdown', press)
  addEventListener('keydown', key)
  return () => { removeEventListener('pointerdown', press); removeEventListener('keydown', key) }
}
