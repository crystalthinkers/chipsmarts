import { useState } from 'react'

const QUESTIONS: { ask: string; options: string[]; right: number; why: string }[] = [
  { ask: 'You put $10 on 17 and it lands. How much do you win?', options: ['$370', '$360', '$350'], right: 2, why: 'One number pays 35 to 1, so $10 wins $350. You also get your $10 back.' },
  { ask: 'Red has come up five times in a row. On a European wheel, what is the chance of red next?', options: ['48.6%, the same as always', 'Lower, because black is due', 'Higher, because red is hot'], right: 0, why: 'The wheel has no memory. Red covers 18 of the 37 pockets on every spin.' },
  { ask: 'Which wheel gives you the better price?', options: ['American, with 0 and 00', 'European, with a single 0', 'They cost the same'], right: 1, why: 'The extra 00 nearly doubles the house edge, from 2.70% to 5.26%.' },
  { ask: 'On a European wheel, which bet costs more on average for each $100 you put down?', options: ['One number', 'Red', 'Neither, they cost the same'], right: 2, why: 'Both cost $2.70 on average. One number just swings much more wildly.' },
  { ask: 'You start at $10 and double after every loss. After six losses in a row, what is your next bet?', options: ['$320', '$640', '$120'], right: 1, why: 'The bets go $10, $20, $40, $80, $160, $320, then $640. You have already lost $630.' },
  { ask: 'A system finishes ahead in 62 of 100 sessions. Does it make money?', options: ['Yes, it wins more often than it loses', 'No, the losing sessions are bigger'], right: 1, why: "Raising bets after losses buys many small wins and a few very large losses. The house edge doesn't change." },
]

export function Quiz() {
  const [at, setAt] = useState(0)
  const [picked, setPicked] = useState<number>()
  const [score, setScore] = useState(0)
  const q = QUESTIONS[at]

  if (!q) return (
    <div className="quiz">
      <p className="score"><b>{score} of {QUESTIONS.length}</b></p>
      <p className="mt-3 text-lg text-soft">{score === QUESTIONS.length ? 'Perfect. You know the odds better than most people at the table.' : 'The other Learn tabs answer every question. Have a look, then beat your score.'}</p>
      <button className="go" onClick={() => { setAt(0); setScore(0); setPicked(undefined) }}>Play again</button>
    </div>
  )
  return (
    <div className="quiz">
      <div className="steps flex gap-2" role="img" aria-label={`Question ${at + 1} of ${QUESTIONS.length}`}>{QUESTIONS.map((_, i) => <i key={i} className={i < at ? 'done' : i === at ? 'now' : ''} />)}</div>
      <h3>{q.ask}</h3>
      <div className="options">
        {q.options.map((o, i) => (
          <button key={o} data-key={i + 1} disabled={picked !== undefined} className={picked === undefined ? '' : i === q.right ? 'right' : i === picked ? 'wrong' : ''}
            onClick={() => { setPicked(i); if (i === q.right) setScore(score + 1) }}>{o}</button>
        ))}
      </div>
      <div className="why" aria-live="polite">
        {picked !== undefined && <><p><b>{picked === q.right ? 'Right.' : 'Not quite.'}</b> {q.why}</p><button className="go" data-key="space" onClick={() => { setAt(at + 1); setPicked(undefined) }}>{at + 1 < QUESTIONS.length ? 'Next question' : 'See your score'}</button></>}
      </div>
    </div>
  )
}
