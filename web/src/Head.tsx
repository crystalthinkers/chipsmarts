import type { ReactNode } from 'react'
import { Link, useUrl } from './router'

/** Whether the page shows its lessons instead of the table. */
export const useLearn = () => useUrl().searchParams.get('view') === 'learn'

/** Every game opens the same way: its name, then Play or Learn. Roulette also has the strategy tester. */
export function Head({ title, home, test, children }: { title: string; home: string; test?: boolean; children?: ReactNode }) {
  const url = useUrl(), learn = useLearn(), testing = !!test && url.pathname !== home
  const play = url.searchParams.get('play')
  const to = (view?: string) => {
    const q = new URLSearchParams({ ...(play ? { play } : {}), ...(view ? { view } : {}) }).toString()
    return home + (q ? '?' + q : '')
  }
  const tab = (href: string, on: boolean, name: ReactNode) => <Link to={href} aria-current={on ? 'page' : undefined}>{name}</Link>
  return (
    <div className="head">
      <h1>{title}</h1>
      <div className="views" role="navigation" aria-label={title}>
        {tab(to(), !learn && !testing, 'Play')}
        {tab(to('learn'), learn && !testing, 'Learn')}
        {test && tab('/lab', testing, <>Test<span className="max-sm:hidden"> a strategy</span></>)}
      </div>
      {children && <div className="extra">{children}</div>}
    </div>
  )
}
