import { useEffect, useState } from 'react'
import { Account } from './Account'
import { api, STATIC, type User } from './api'
import { Home } from './Home'
import { Lab } from './Lab'
import { Logo } from './Logo'
import { Community, Mine } from './Library'
import { Link, go, useUrl } from './router'
import { WalletButton } from './wallet'

const Missing = () => <section className="band"><h1>Page not found</h1><p className="mt-3 text-lg text-soft"><Link to="/">Go to the home page</Link></p></section>

const TABS: [string, string, string][] = [
  ['/', 'Practice', 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 3v5M12 16v5M3 12h5M16 12h5M12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z'],
  ['/lab', 'Test', 'M4 20V10M10 20V4M16 20v-8M21 20H3'],
  ['/mine', 'Saved', 'M6 3h12v18l-6-4.5L6 21z'],
]

export function App() {
  const url = useUrl()
  const [user, setUser] = useState<User | null | undefined>()
  useEffect(() => {
    api<User | null>('/me').then(setUser, () => setUser(null))
  }, [])

  const [, page, arg] = url.pathname.split('/')
  const signOut = async () => {
    await api('/logout', 'POST')
    setUser(null)
    go('/')
  }

  const here = page === '' ? '/' : page === 's' || page === 'mine' ? '/mine' : '/' + page
  let view
  if (page === '') view = <Home play={url.searchParams.get('play')} />
  else if (page === 'lab' || page === 's') view = <Lab key={url.pathname + url.search} user={user} id={page === 's' ? Number(arg) : undefined} from={url.searchParams.get('from')} share={url.searchParams.get('share')} />
  else if (page === 'mine') view = <Mine user={user} />
  else if (STATIC) view = <Missing />
  else if (page === 'community') view = <Community key="all" />
  else if (page === 'u' && arg) view = <Community key={arg} author={decodeURIComponent(arg)} />
  else if (page === 'account') view = <Account onDone={setUser} next={url.searchParams.get('next')} />
  else view = <Missing />

  return (
    <>
      <nav>
        <Link to="/" className="logo"><Logo />ChipSmarts</Link>
        <div className={STATIC ? 'links' : ''}>
          <Link to="/" aria-current={here === '/' ? 'page' : undefined}>Practice</Link>
          <Link to="/lab" aria-current={here === '/lab' ? 'page' : undefined}>Test a strategy</Link>
          {!STATIC && <Link to="/community">Community</Link>}
          {user && <Link to="/mine" aria-current={here === '/mine' ? 'page' : undefined}>Saved</Link>}
          {STATIC ? null : user ? <button className="text" onClick={signOut}>Sign out {user.username}</button> : <Link to="/account">Sign in</Link>}
        </div>
        <WalletButton />
      </nav>
      <main>{view}</main>
      <div className="tabs">
        {TABS.map(([to, name, d]) => <Link key={to} to={to} aria-current={here === to ? 'page' : undefined}><svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>{name}</Link>)}
      </div>
      <footer>
        <p>ChipSmarts is for education and entertainment. No real money is played here. For adults of legal gambling age.</p>
        <p>If gambling has stopped being fun, help is free. British Columbia: Gambling Support BC, 1-888-795-6111. United States: 1-800-GAMBLER.</p>
      </footer>
    </>
  )
}
