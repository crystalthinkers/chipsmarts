import type { Settings } from './api'
import { getWallet, useWallet } from './wallet'

/** How much the player started this session with. */
export const getMoney = () => getWallet().start
export const useMoney = () => useWallet().start

/** The nearest easy bet at or below an amount: 1, 2, 5, 10, 20, 50 and so on. */
export function round(n: number) {
  if (n < 2) return 1
  const ten = 10 ** Math.floor(Math.log10(n))
  return ten * (n / ten >= 5 ? 5 : n / ten >= 2 ? 2 : 1)
}

/** Table settings that suit an amount: open at about 1%, with a limit of 50 opening bets. */
export function plan(bankroll: number): Pick<Settings, 'bankroll' | 'openingBet' | 'tableLimit'> {
  const openingBet = round(bankroll / 100)
  return { bankroll, openingBet, tableLimit: openingBet * 50 }
}

/** Chips for the tray, and the small and large bets that suit the amount. */
export const tray = (bankroll: number) =>
  bankroll < 200 ? { chips: [1, 2, 5, 10], small: 1, large: 5 }
  : bankroll < 2000 ? { chips: [1, 5, 25, 100], small: 5, large: 25 }
  : bankroll < 20000 ? { chips: [1, 5, 25, 100, 500], small: 25, large: 100 }
  : { chips: [1, 25, 100, 500, 1000], small: 100, large: 500 }
