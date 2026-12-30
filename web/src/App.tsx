import { useEffect, useRef, useState } from 'react'
import { Account } from './Account'
import { api, STATIC, type User } from './api'
import { Baccarat } from './Baccarat'
import { Blackjack } from './Blackjack'
import { Head } from './Head'
import { Home } from './Home'
import { Lab } from './Lab'
import { Logo } from './Logo'
import { Community, Mine } from './Library'
import { Poker } from './Poker'
import { Link, go, useUrl } from './router'
import { listenForKeys } from './keys'
import { Safety } from './Safety'
import { Slots } from './Slots'
import { VideoPoker } from './VideoPoker'
import { startTour, Tour } from './Tour'
import { SoundButton, WalletButton } from './wallet'

const Missing = () => <section className="band"><h1>Page not found</h1><p className="mt-3 text-lg text-soft">That link doesn't lead anywhere. Pick a game instead.</p><div className="mt-5 flex flex-wrap gap-2.5">{LINKS.map(([to, name]) => <Link key={to} className="btn" to={to}>{name}</Link>)}</div></section>

const LINKS: [string, string][] = [['/', 'Roulette'], ['/blackjack', 'Blackjack'], ['/poker', 'Poker'], ['/video-poker', 'Video poker'], ['/baccarat', 'Baccarat'], ['/slots', 'Slots']]
const TABS: [string, string, string][] = [
  ['/', 'Roulette', 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 3v5M12 16v5M3 12h5M16 12h5M12 9.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5z'],
  ['/blackjack', 'Blackjack', 'M8 3h10a2 2 0 0 1 2 2v12M4 7h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM10 11v6M7.500 14h5'],
  ['/poker', 'Poker', 'M12 3C7 8 4 10.500 4 14a4 4 0 0 0 7 2.500L9 21h6l-2-4.500A4 4 0 0 0 20 14c0-3.500-3-6-8-11z'],
  ['/slots', 'Slots', 'M3 5h15v14H3zM8 5v14M13 5v14M18 11h2.500V6'],
]

const MORE: [string, string, string][] = [
  ['/video-poker', 'Video poker', 'Keep the best cards and draw once'], ['/baccarat', 'Baccarat', 'Back the Player or the Banker'],
]

export function App() {
  const more = useRef<HTMLDialogElement>(null)
  const url = useUrl()
  const [user, setUser] = useState<User | null | undefined>()
  useEffect(() => {
    api<User | null>('/me').then(setUser, () => setUser(null))
  }, [])

  useEffect(listenForKeys, [])
  // Going to another page closes whatever is open over this one.
  useEffect(() => { document.querySelectorAll<HTMLDialogElement>('dialog[open]').forEach(d => d.close()) }, [url.href])

  const [, page, arg] = url.pathname.split('/')
  const signOut = async () => {
    await api('/logout', 'POST')
    setUser(null)
    go('/')
  }

  const here = page === '' ? '/' : page === 's' || page === 'mine' || page === 'lab' ? '/' : '/' + page
  const title = LINKS.find(([to]) => to === here)?.[1], learning = url.searchParams.get('view') === 'learn'
  const heading = page === 'mine' ? 'Saved strategies' : page === 'lab' || page === 's' ? 'Test a roulette strategy' : title ? (learning ? 'Learn ' + title.toLowerCase() : title) : ''
  useEffect(() => { document.title = heading ? heading + ' | ChipSmarts' : 'ChipSmarts' }, [heading])
  let view
  if (page === '') view = <Home play={url.searchParams.get('play')} />
  else if (page === 'blackjack') view = <Blackjack />
  else if (page === 'poker') view = <Poker />
  else if (page === 'video-poker') view = <VideoPoker />
  else if (page === 'slots') view = <Slots />
  else if (page === 'baccarat') view = <Baccarat />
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
          {LINKS.map(([to, name]) => <Link key={to} to={to} aria-current={here === to ? 'page' : undefined}>{name}</Link>)}
          {!STATIC && user && <Link to="/mine">Saved</Link>}
          {!STATIC && <Link to="/community">Community</Link>}
          {STATIC ? null : user ? <button className="text" onClick={signOut}>Sign out {user.username}</button> : <Link to="/account">Sign in</Link>}
        </div>
        <SoundButton />
        <WalletButton />
      </nav>
      <main>{['lab', 's', 'mine'].includes(page) && <header className="band hero slim"><Head title="Roulette" home="/" test /></header>}<Safety key={page}>{view}</Safety></main>
      <div className="tabs">
        {TABS.map(([to, name, d]) => <Link key={to} to={to} aria-current={here === to ? 'page' : undefined}><svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>{name}</Link>)}
        <button type="button" aria-current={MORE.some(([to]) => to === here) ? 'page' : undefined} onClick={() => more.current?.showModal()}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5h5v5H5zM14 5h5v5h-5zM5 14h5v5H5zM14 14h5v5h-5z" /></svg>More</button>
      </div>
      <dialog ref={more} aria-labelledby="more-title" onClick={e => e.target === e.currentTarget && e.currentTarget.close()}>
        <div className="sheet">
          <header><h2 id="more-title" className="text-[27px]">More games</h2><button type="button" className="go" onClick={() => more.current?.close()}>Done</button></header>
          <div className="more">{MORE.map(([to, name, about]) => <div key={to} onClick={() => more.current?.close()}><Link to={to} aria-current={here === to ? 'page' : undefined}><b>{name}</b>{about}</Link></div>)}</div>
        </div>
      </dialog>
      <Tour />
      <footer>
        <button type="button" className="text" onClick={() => { go('/'); startTour() }}>Show me around</button>
        <p>ChipSmarts is for education and entertainment. No real money is played here. For adults of legal gambling age.</p>
        <p>If gambling has stopped being fun, help is free. British Columbia: Gambling Support BC, 1-888-795-6111. United States: 1-800-GAMBLER.</p>
      </footer>
    </>
  )
}
