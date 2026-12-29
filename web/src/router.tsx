import { STATIC } from './api'
import { useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent } from 'react'

const listen = (f: () => void) => {
  addEventListener('popstate', f)
  return () => removeEventListener('popstate', f)
}
// A static host can't answer deep links, so there the route lives after the #.
const current = () => (STATIC ? location.origin + (location.hash.slice(1) || '/') : location.href)
const href = (to: string) => (STATIC ? '#' + to : to)
export const useUrl = () => new URL(useSyncExternalStore(listen, current))

export function go(to: string, replace = false) {
  history[replace ? 'replaceState' : 'pushState'](null, '', href(to))
  dispatchEvent(new PopStateEvent('popstate'))
  if (!replace) scrollTo(0, 0)
}

export function Link({ to, ...rest }: { to: string } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  const click = (e: MouseEvent) => {
    if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    go(to)
  }
  return <a {...rest} href={href(to)} onClick={click} />
}
