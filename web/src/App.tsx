import { useEffect, useState } from 'react'
import { Account } from './Account'
import { api, STATIC, type User } from './api'
import { Home } from './Home'
import { Lab } from './Lab'
import { Logo } from './Logo'
import { Community, Mine } from './Library'
import { Link, go, useUrl } from './router'

const Missing = () => <section className="band"><h1>Page not found</h1><p className="lead"><Link to="/">Go to the home page</Link></p></section>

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

  let view
  if (page === '') view = <Home />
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
        <div>
          <Link to="/">Practice</Link>
          <Link to="/lab">Test a strategy</Link>
          {!STATIC && <Link to="/community">Community</Link>}
          {user && <Link to="/mine">Saved</Link>}
          {STATIC ? null : user ? <button className="text" onClick={signOut}>Sign out {user.username}</button> : <Link to="/account">Sign in</Link>}
        </div>
      </nav>
      <main>{view}</main>
      <footer>
        <p>ChipSmarts is for education and entertainment. No real money is played here. For adults of legal gambling age.</p>
        <p>If gambling has stopped being fun, help is free. British Columbia: Gambling Support BC, 1-888-795-6111. United States: 1-800-GAMBLER.</p>
      </footer>
    </>
  )
}
