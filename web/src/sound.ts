// Every sound is made in the browser, so there are no files to download.
import { getPrefs } from './prefs'

let audio: AudioContext | undefined
/** The audio output, if sound is on and the visitor has already tapped something. Browsers block it before that. */
function output() {
  if (!getPrefs().sound || navigator.userActivation?.hasBeenActive === false) return
  try {
    audio ??= new AudioContext()
    if (audio.state === 'suspended') void audio.resume()
    return audio
  } catch { /* sound is optional */ }
}

function tone(a: AudioContext, pitch: number, wait: number, length: number, loud: number, shape: OscillatorType = 'sine', to = pitch) {
  const at = a.currentTime + wait, osc = a.createOscillator(), gain = a.createGain()
  osc.type = shape
  osc.frequency.setValueAtTime(pitch, at)
  osc.frequency.exponentialRampToValueAtTime(to, at + length)
  gain.gain.setValueAtTime(0.0001, at)
  gain.gain.exponentialRampToValueAtTime(loud, at + 0.008)
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length)
  osc.connect(gain).connect(a.destination)
  osc.start(at)
  osc.stop(at + length + 0.02)
  return osc
}
let noise: AudioBuffer | undefined
function hiss(a: AudioContext, pitch: number, wait: number, length: number, loud: number) {
  if (!noise) {
    noise = a.createBuffer(1, a.sampleRate / 4, a.sampleRate)
    const data = noise.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
  }
  const at = a.currentTime + wait, source = a.createBufferSource(), filter = a.createBiquadFilter(), gain = a.createGain()
  source.buffer = noise
  filter.type = 'bandpass'
  filter.frequency.value = pitch
  gain.gain.setValueAtTime(loud, at)
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length)
  source.connect(filter).connect(gain).connect(a.destination)
  source.start(at)
  source.stop(at + length)
  return source
}

export function chipSound() {
  const a = output()
  if (a) { tone(a, 2300, 0, 0.05, 0.05, 'triangle'); tone(a, 3100, 0.035, 0.05, 0.035, 'triangle') }
}
let dealt = 0
/** Cards that turn over together sound one after another. */
export function cardSound() {
  const a = output()
  if (!a) return
  dealt = Math.max(a.currentTime, dealt + 0.07)
  if (dealt - a.currentTime < 0.5) hiss(a, 2600, dealt - a.currentTime, 0.07, 0.16)
}
export function reelSound() {
  const a = output()
  if (a) tone(a, 190, 0, 0.09, 0.12, 'triangle', 90)
}
/** The ball ticking round the wheel, slowing as it goes. Returns a way to stop it early. */
export function ballSound(seconds: number) {
  const a = output()
  if (!a) return () => {}
  const ticks: AudioScheduledSourceNode[] = []
  for (let t = 0, gap = 0.045; t < seconds * 0.93; t += gap, gap *= 1.045) ticks.push(hiss(a, 3400, t, 0.03, 0.1))
  return () => ticks.forEach(s => { try { s.stop() } catch { /* already over */ } })
}
/** Only real profit sounds like a win. Getting back less than the bet doesn't. */
export function resultSound(net: number) {
  const a = output()
  if (!a) return
  if (net > 0) [523, 659, 784, 1047].forEach((p, i) => tone(a, p, i * 0.085, 0.28, 0.07, 'triangle'))
  else if (net < 0) tone(a, 220, 0, 0.26, 0.07, 'sine', 150)
  else tone(a, 440, 0, 0.14, 0.05)
}
