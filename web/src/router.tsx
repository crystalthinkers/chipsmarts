import { useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent } from 'react'

const listen = (f: () => void) => {
  addEventListener('popstate', f)
  return () => removeEventListener('popstate', f)
}
export const useUrl = () => new URL(useSyncExternalStore(listen, () => location.href))

export function go(to: string, replace = false) {
  history[replace ? 'replaceState' : 'pushState'](null, '', to)
  dispatchEvent(new PopStateEvent('popstate'))
  if (!replace) scrollTo(0, 0)
}

export function Link({ to, ...rest }: { to: string } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  const click = (e: MouseEvent) => {
    if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    go(to)
  }
  return <a {...rest} href={to} onClick={click} />
}
