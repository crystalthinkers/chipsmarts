import { useRef, useState } from 'react'
import type { Builtin, Saved } from './api'
import type { Chip } from './bets'

type Props = {
  list: Builtin[]
  /** Key of the chosen strategy, or nothing for free play. */
  value?: string
  /** What the button says. */
  label: string
  pick: (key: string) => void
  disabled?: boolean
  saved?: Saved[]
  /** Offers free play, ready-made bets and the builder. Only the table needs them. */
  table?: { bets: Sample[]; place: (bet: Chip[]) => void }
}
export type Sample = { name: string; about: string; chips: Chip[]; off?: boolean }

/** A button that opens every strategy, grouped, with a worked example of each. */
export function Strategies({ list, value, label, pick, disabled, saved = [], table }: Props) {
  const box = useRef<HTMLDialogElement>(null)
  const [bets, setBets] = useState(false)
  const choose = (act: () => void) => { box.current?.close(); act() }
  const item = (key: string, name: string, how: string, example?: string) => (
    <button type="button" key={key} aria-pressed={key === (value ?? '')} onClick={() => choose(() => pick(key))}>
      <b>{name}</b><span>{how}</span>{example && <small>{example}</small>}
    </button>
  )
  const open = () => {
    setBets(false)
    box.current?.showModal()
    box.current?.querySelector('.book [aria-pressed=true]')?.scrollIntoView({ block: 'center' })
  }
  return (
    <>
      <button type="button" className="pick book-open" aria-haspopup="dialog" disabled={disabled} onClick={open}>{label}</button>
      <dialog ref={box} className="wide-sheet" aria-labelledby="book-title" onClick={e => e.target === e.currentTarget && e.currentTarget.close()}>
        <div className="sheet">
          <header><h2 id="book-title" className="text-[27px]">Pick a strategy</h2><button type="button" onClick={() => box.current?.close()}>Close</button></header>
          {table && <div className="choice flex" role="group" aria-label="What to pick">
            <button type="button" aria-pressed={!bets} onClick={() => setBets(false)}>Strategies</button>
            <button type="button" aria-pressed={bets} onClick={() => setBets(true)}>Sample bets</button>
          </div>}
          {table && bets ? <>
          <p className="text-[15px] text-soft">Tap one to put it on the table in free play, then spin.</p>
          <div className="book samples">
            {table.bets.map(s => <button type="button" key={s.name} disabled={s.off} onClick={() => choose(() => table.place(s.chips))}><b>{s.name}</b><span>{s.about}</span></button>)}
          </div>
          </> : <>
          {table && <div className="book">
            {item('', 'Free play', 'Bet however you like.')}
            {item('build', 'Make your own', 'Choose the bets and the rules yourself.')}
          </div>}
          {saved.length > 0 && <><h3>Your strategies</h3><div className="book">{saved.map(s => item('s' + s.id, s.name, s.notes || 'Saved in your list.'))}</div></>}
          {[...new Set(list.map(b => b.group))].map(group => (
            <section key={group}><h3>{group}</h3><div className="book">{list.filter(b => b.group === group).map(b => item(b.key, b.name, b.how, b.example))}</div></section>
          ))}
          <p className="text-[15px] text-soft">No strategy beats the house edge. They change how you win and lose, not the odds.</p>
          </>}
        </div>
      </dialog>
    </>
  )
}
