import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useUrl } from './router'
import { getWallet } from './wallet'

const KEY = 'chipsmarts-toured', START = 'chipsmarts-tour'
let asked = false // Survives the move to the roulette table from another page.
export const startTour = () => { asked = true; dispatchEvent(new Event(START)) }

const STEPS: [string, string, string][] = [
  ['.felt', 'Place your bets here', 'Tap red, a number or any other spot to put down a chip. Two are already there to get you started.'],
  ['.launch', 'Then spin', 'The number that lands turns gold, and green labels show what your bets paid.'],
  ['.summary', 'See your chances first', 'Before every spin you can see how likely you are to profit, and what you could win or lose.'],
  ['.book-open', 'Try a famous strategy', 'Pick one and the coach places each bet and tells you why. Sample bets are in here too.'],
  ['.wallet', 'It\'s all play money', 'One wallet follows you through every game. Tap it to see how you\'re doing or to start again.'],
]
const seen = () => { try { return !!localStorage.getItem(KEY) } catch { return true } }

/** Shows a new visitor round the roulette table, one part at a time. */
export function Tour() {
  const url = useUrl(), atTable = url.pathname === '/' && !url.search
  const [step, setStep] = useState<number>()
  const [spot, setSpot] = useState<{ x: number; y: number; w: number; h: number; left: number; top: number }>()
  const box = useRef<HTMLDialogElement>(null), card = useRef<HTMLDivElement>(null)
  const on = step !== undefined

  useEffect(() => {
    // The table needs a moment to draw before it can be pointed at.
    const begin = () => { asked = false; if (document.querySelector('.felt') && !document.querySelector('dialog[open]')) setStep(0) }
    let timer = atTable && (asked || (!seen() && !getWallet().rounds)) ? window.setTimeout(begin, 900) : 0
    const again = () => { clearTimeout(timer); timer = window.setTimeout(begin, 400) }
    addEventListener(START, again)
    return () => { clearTimeout(timer); removeEventListener(START, again) }
  }, [atTable])

  useEffect(() => {
    if (!on) return
    box.current?.showModal()
    try { localStorage.setItem(KEY, '1') } catch { /* storage is optional */ }
  }, [on])

  useLayoutEffect(() => {
    if (step === undefined) return
    const target = document.querySelector(STEPS[step][0])
    if (!target) return setStep(undefined)
    target.scrollIntoView({ block: 'center' })
    const place = () => {
      const r = target.getBoundingClientRect(), pad = 8, gap = 14, wide = card.current!.offsetWidth, tall = card.current!.offsetHeight
      const x = Math.max(4, r.left - pad), y = Math.max(4, r.top - pad), right = Math.min(innerWidth - 4, r.right + pad), bottom = Math.min(innerHeight - 4, r.bottom + pad)
      const top = bottom + gap + tall < innerHeight - 8 ? bottom + gap : y - gap - tall > 8 ? y - gap - tall : innerHeight - tall - 16
      setSpot({ x, y, w: right - x, h: bottom - y, top, left: Math.min(Math.max(16, (x + right) / 2 - wide / 2), innerWidth - wide - 16) })
    }
    place()
    addEventListener('resize', place)
    addEventListener('scroll', place, true)
    return () => { removeEventListener('resize', place); removeEventListener('scroll', place, true) }
  }, [step])

  if (step === undefined) return null
  const end = () => { box.current?.close(); setStep(undefined); scrollTo(0, 0) }
  const last = step === STEPS.length - 1
  return (
    <dialog ref={box} className="tour" aria-labelledby="tour-title" onClose={() => setStep(undefined)}>
      {spot && <div className="light" style={{ left: spot.x, top: spot.y, width: spot.w, height: spot.h }} />}
      <div ref={card} className="tour-card" style={spot ? { left: spot.left, top: spot.top } : { visibility: 'hidden' }}>
        <div aria-live="polite"><h2 id="tour-title" className="text-[24px]">{STEPS[step][1]}</h2><p className="mt-1.5">{STEPS[step][2]}</p></div>
        <div className="flex items-center gap-2">
          <span className="mr-auto text-[15px] text-soft">{step + 1} of {STEPS.length}</span>
          {step ? <button type="button" onClick={() => setStep(step - 1)}>Back</button> : <button type="button" onClick={end}>Skip tour</button>}
          <button type="button" className="go" autoFocus onClick={() => (last ? end() : setStep(step + 1))}>{last ? 'Start playing' : 'Next'}</button>
        </div>
      </div>
    </dialog>
  )
}
