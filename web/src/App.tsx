import { useEffect, useState } from 'react'
import { Account } from './Account'
import { api, type User } from './api'
import { Home } from './Home'
import { Lab } from './Lab'
import { Community, Mine } from './Library'
import { Link, go, useUrl } from './router'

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
  else if (page === 'lab' || page === 's') view = <Lab key={url.pathname + url.search} user={user} id={page === 's' ? Number(arg) : undefined} from={url.searchParams.get('from')} />
  else if (page === 'community') view = <Community key="all" />
  else if (page === 'u' && arg) view = <Community key={arg} author={decodeURIComponent(arg)} />
  else if (page === 'mine') view = <Mine user={user} />
  else if (page === 'account') view = <Account onDone={setUser} next={url.searchParams.get('next')} />
  else view = <section className="band"><h1>Page not found</h1><p className="lead"><Link to="/">Go to the home page</Link></p></section>

  return (
    <>
      <nav>
        <Link to="/" className="logo">37 Pockets</Link>
        <div>
          <Link to="/lab">Build and test</Link>
          <Link to="/community">Community</Link>
          {user && <Link to="/mine">My strategies</Link>}
          {user ? <button className="text" onClick={signOut}>Sign out {user.username}</button> : <Link to="/account">Sign in</Link>}
        </div>
      </nav>
      <main>{view}</main>
      <footer>
        <p>37 Pockets is for education and entertainment. No real-money play, no betting advice. For adults of legal gambling age.</p>
        <p>If gambling has stopped being fun, help is free. British Columbia: Gambling Support BC, 1-888-795-6111. United States: 1-800-GAMBLER.</p>
      </footer>
    </>
  )
}
