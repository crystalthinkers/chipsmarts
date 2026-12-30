//! Harbour Riches: a jackpot slot whose odds are all known, because every space on the reels is drawn on its own.
//! Pays are whole tenths of the bet, so money always comes out to the cent.

use rand::{rngs::SmallRng, Rng, SeedableRng};
use serde::Serialize;

const CELLS: usize = 15;
const COIN: usize = 6;
const LIGHT: usize = 7;
/// Name, chance in 1,000 for any one space, and pays for 3, 4 and 5 in a row from the left.
const SYMBOLS: [(&str, u32, [u32; 3]); 8] = [
    ("Ship", 43, [100, 500, 2500]),
    ("Anchor", 75, [60, 250, 1000]),
    ("Bell", 110, [40, 120, 500]),
    ("Crab", 160, [20, 60, 250]),
    ("Shell", 210, [10, 30, 120]),
    ("Fish", 240, [5, 20, 80]),
    ("Coin", 140, [0; 3]),
    ("Lighthouse", 22, [0; 3]),
];
/// The row each line crosses on every reel.
const LINES: [[usize; 5]; 10] = [
    [1, 1, 1, 1, 1], [0, 0, 0, 0, 0], [2, 2, 2, 2, 2], [0, 1, 2, 1, 0], [2, 1, 0, 1, 2],
    [0, 0, 1, 2, 2], [2, 2, 1, 0, 0], [1, 0, 0, 0, 1], [1, 2, 2, 2, 1], [0, 1, 1, 1, 0],
];
const MINI: u32 = 100;
const MINOR: u32 = 300;
const MAJOR: u32 = 2500;
const GRAND: u32 = 20_000;
/// What a coin is worth, and its chance in 1,000.
const COINS: [(u32, u32); 6] = [(10, 600), (20, 250), (50, 100), (MINI, 40), (MINOR, 9), (MAJOR, 1)];
const TRIGGER: usize = 6;
const RESPINS: u32 = 3;
/// Chance that a coin lands on an open space in the harbour bonus.
const LAND: f64 = 0.05;
/// Every slice is the same size and equally likely.
const WHEEL: [u32; 24] = [
    MAJOR, 20, 30, MINI, 50, 20, MINOR, 40, MINI, 30, 60, 20, MINI, 50, MINOR, 30, MINI, 40, 20, MINI, 60, MINOR, 30, MINI,
];
const BEAMS: usize = 3;
/// Share of spins that pay anything, and share that pay less than the bet. Measured over 12 million spins by a test.
const HITS: f64 = 0.2386;
const SHORT: f64 = 0.057;
const CHASE: u32 = 2_000_000;

#[derive(Serialize, Clone, Copy)]
pub struct Placed {
    pub cell: usize,
    pub pays: u32,
}

#[derive(Serialize)]
pub struct LineWin {
    pub cells: Vec<usize>,
    pub symbol: usize,
    pub pays: u32,
}

#[derive(Serialize)]
pub struct Harbour {
    /// The coins that started it, then the coins that landed on each extra spin.
    pub rounds: Vec<Vec<Placed>>,
    pub grand: bool,
}

#[derive(Serialize)]
pub struct Spin {
    pub cells: Vec<usize>,
    pub wins: Vec<LineWin>,
    pub harbour: Option<Harbour>,
    /// The wheel slice that came up.
    pub wheel: Option<usize>,
    /// Everything paid, in tenths of the bet.
    pub pays: u32,
    /// How many Mini, Minor, Major and Grand prizes were in it.
    pub jackpots: [u32; 4],
}

#[derive(Serialize)]
pub struct Quick {
    pub pays: u32,
    pub jackpots: [u32; 4],
}

#[derive(Serialize)]
pub struct Chase {
    pub spins: u32,
    pub found: bool,
    /// Paid back over all those spins, in bets.
    pub back: f64,
    pub jackpots: [u32; 4],
}

fn pick<const N: usize>(rng: &mut SmallRng, weights: [u32; N]) -> usize {
    let mut n = rng.random_range(0..1000u32);
    weights.iter().position(|w| if n < *w { true } else { n -= w; false }).unwrap()
}

fn tier(pays: u32) -> Option<usize> {
    [MINI, MINOR, MAJOR].iter().position(|j| *j == pays)
}

fn line_wins(cells: &[usize; CELLS]) -> impl Iterator<Item = (usize, usize, u32)> + '_ {
    LINES.iter().enumerate().filter_map(move |(i, rows)| {
        let at = |reel: usize| cells[rows[reel] * 5 + reel];
        let first = at(0);
        let n = (1..5).take_while(|r| at(*r) == first).count() + 1;
        (first < COIN && n >= 3).then(|| (i, n, SYMBOLS[first].2[n - 3]))
    })
}

fn one(rng: &mut SmallRng) -> Spin {
    let weights = SYMBOLS.map(|s| s.1);
    let cells: [usize; CELLS] = std::array::from_fn(|_| pick(rng, weights));
    let mut jackpots = [0; 4];
    let mut pays = 0;
    let wins: Vec<LineWin> = line_wins(&cells)
        .map(|(i, n, p)| LineWin { cells: (0..n).map(|r| LINES[i][r] * 5 + r).collect(), symbol: cells[LINES[i][0] * 5], pays: p })
        .collect();
    pays += wins.iter().map(|w| w.pays).sum::<u32>();
    let count = |s: usize| cells.iter().filter(|c| **c == s).count();
    let mut won = |p: u32, jackpots: &mut [u32; 4]| {
        pays += p;
        if let Some(t) = tier(p) {
            jackpots[t] += 1;
        }
    };
    let harbour = (count(COIN) >= TRIGGER).then(|| {
        let mut full = cells.map(|c| c == COIN);
        let mut drop = |rng: &mut SmallRng, at: Vec<usize>| -> Vec<Placed> {
            at.into_iter().map(|cell| {
                let p = COINS[pick(rng, COINS.map(|c| c.1))].0;
                won(p, &mut jackpots);
                Placed { cell, pays: p }
            }).collect()
        };
        let first = drop(rng, (0..CELLS).filter(|c| full[*c]).collect());
        let mut rounds = vec![first];
        let mut left = RESPINS;
        while left > 0 && full.contains(&false) {
            let new: Vec<usize> = (0..CELLS).filter(|c| !full[*c] && rng.random_bool(LAND)).collect();
            new.iter().for_each(|c| full[*c] = true);
            left = if new.is_empty() { left - 1 } else { RESPINS };
            let landed = drop(rng, new);
            rounds.push(landed);
        }
        Harbour { rounds, grand: !full.contains(&false) }
    });
    let wheel = (count(LIGHT) >= BEAMS).then(|| rng.random_range(0..WHEEL.len()));
    if let Some(slice) = wheel {
        won(WHEEL[slice], &mut jackpots);
    }
    if harbour.as_ref().is_some_and(|h| h.grand) {
        pays += GRAND;
        jackpots[3] += 1;
    }
    Spin { cells: cells.to_vec(), wins, harbour, wheel, pays, jackpots }
}

/// One spin, with everything needed to show it.
pub fn spin(seed: u64) -> Spin {
    one(&mut SmallRng::seed_from_u64(seed))
}

/// Many spins, with only what each one paid.
pub fn run(seed: u64, spins: u32) -> Result<Vec<Quick>, String> {
    if !(1..=500).contains(&spins) {
        return Err("Play between 1 and 500 spins at a time.".into());
    }
    let mut rng = SmallRng::seed_from_u64(seed);
    Ok((0..spins).map(|_| { let s = one(&mut rng); Quick { pays: s.pays, jackpots: s.jackpots } }).collect())
}

/// Keeps spinning until the Grand lands.
pub fn chase(seed: u64) -> Chase {
    let mut rng = SmallRng::seed_from_u64(seed);
    let (mut back, mut jackpots) = (0u64, [0; 4]);
    for n in 1..=CHASE {
        let s = one(&mut rng);
        back += s.pays as u64;
        (0..4).for_each(|i| jackpots[i] += s.jackpots[i]);
        if jackpots[3] > 0 {
            return Chase { spins: n, found: true, back: back as f64 / 10.0, jackpots };
        }
    }
    Chase { spins: CHASE, found: false, back: back as f64 / 10.0, jackpots }
}

#[derive(Serialize)]
pub struct Symbol {
    pub name: &'static str,
    pub pays: [f64; 3],
}

#[derive(Serialize)]
pub struct Prize {
    pub name: &'static str,
    /// In bets.
    pub pays: f64,
    /// Chance of at least one on a spin.
    pub chance: f64,
    /// Average share of each bet it gives back.
    pub back: f64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Odds {
    pub symbols: Vec<Symbol>,
    pub lines: Vec<[usize; 5]>,
    pub wheel: Vec<u32>,
    /// Grand, Major, Minor and Mini.
    pub jackpots: Vec<Prize>,
    pub harbour: f64,
    pub beam: f64,
    /// Shares of each bet paid back by line wins, and by ordinary coins and wheel slices.
    pub from_lines: f64,
    pub from_coins: f64,
    pub back: f64,
    pub hits: f64,
    pub short: f64,
}

/// Exact odds, worked out rather than simulated.
pub fn odds() -> Odds {
    let p = |s: usize| SYMBOLS[s].1 as f64 / 1000.0;
    let from_lines: f64 = LINES.len() as f64
        * (0..COIN).map(|s| {
            let (q, pay) = (p(s), SYMBOLS[s].2.map(|x| x as f64 / 10.0));
            q.powi(3) * (1.0 - q) * pay[0] + q.powi(4) * (1.0 - q) * pay[1] + q.powi(5) * pay[2]
        }).sum::<f64>();

    let choose = |n: usize, k: usize| (0..k).fold(1.0, |a, i| a * (n - i) as f64 / (i + 1) as f64);
    // ends[left][n][m]: chance that n coins with `left` spins to go finish as m coins.
    let mut ends = vec![vec![[0.0f64; CELLS + 1]; CELLS + 1]; RESPINS as usize + 1];
    for n in (0..=CELLS).rev() {
        for left in 0..=RESPINS as usize {
            if left == 0 || n == CELLS {
                ends[left][n][n] = 1.0;
                continue;
            }
            let open = CELLS - n;
            let mut out = [0.0; CELLS + 1];
            for k in 0..=open {
                let chance = choose(open, k) * LAND.powi(k as i32) * (1.0 - LAND).powi((open - k) as i32);
                let next = if k == 0 { ends[left - 1][n] } else { ends[RESPINS as usize][n + k] };
                (0..=CELLS).for_each(|m| out[m] += chance * next[m]);
            }
            ends[left][n] = out;
        }
    }
    let kinds = [MAJOR, MINOR, MINI];
    let coin = |j: u32| COINS.iter().find(|c| c.0 == j).unwrap().1 as f64 / 1000.0;
    let slices = |j: u32| WHEEL.iter().filter(|w| **w == j).count() as f64 / WHEEL.len() as f64;
    let (mut harbour, mut beam, mut landed, mut grand, mut none) = (0.0, 0.0, 0.0, 0.0, [0.0; 3]);
    for n in 0..=CELLS {
        for l in 0..=CELLS - n {
            let here = choose(CELLS, n) * choose(CELLS - n, l) * p(COIN).powi(n as i32) * p(LIGHT).powi(l as i32) * (1.0 - p(COIN) - p(LIGHT)).powi((CELLS - n - l) as i32);
            let end = (n >= TRIGGER).then(|| ends[RESPINS as usize][n]);
            if let Some(e) = end {
                harbour += here;
                grand += here * e[CELLS];
                landed += here * e.iter().enumerate().map(|(m, q)| m as f64 * q).sum::<f64>();
            }
            beam += if l >= BEAMS { here } else { 0.0 };
            for (i, j) in kinds.iter().enumerate() {
                let no_coin = end.map_or(1.0, |e| e.iter().enumerate().map(|(m, q)| q * (1.0 - coin(*j)).powi(m as i32)).sum());
                none[i] += here * no_coin * if l >= BEAMS { 1.0 - slices(*j) } else { 1.0 };
            }
        }
    }
    let mut jackpots = vec![Prize { name: "Grand", pays: GRAND as f64 / 10.0, chance: grand, back: grand * GRAND as f64 / 10.0 }];
    for (i, name) in ["Major", "Minor", "Mini"].into_iter().enumerate() {
        let pays = kinds[i] as f64 / 10.0;
        jackpots.push(Prize { name, pays, chance: 1.0 - none[i], back: pays * (landed * coin(kinds[i]) + beam * slices(kinds[i])) });
    }
    let small = |list: &mut dyn Iterator<Item = (u32, f64)>| list.filter(|x| tier(x.0).is_none()).map(|(v, w)| v as f64 / 10.0 * w).sum::<f64>();
    let from_coins = landed * small(&mut COINS.iter().map(|c| (c.0, c.1 as f64 / 1000.0))) + beam * small(&mut WHEEL.iter().map(|w| (*w, 1.0 / WHEEL.len() as f64)));
    let back = from_lines + from_coins + jackpots.iter().map(|j| j.back).sum::<f64>();
    Odds {
        symbols: SYMBOLS.iter().map(|s| Symbol { name: s.0, pays: s.2.map(|p| p as f64 / 10.0) }).collect(),
        lines: LINES.to_vec(),
        wheel: WHEEL.to_vec(),
        jackpots, harbour, beam, from_lines, from_coins, back,
        hits: HITS, short: SHORT,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn design_adds_up() {
        assert_eq!(SYMBOLS.iter().map(|s| s.1).sum::<u32>(), 1000);
        assert_eq!(COINS.iter().map(|s| s.1).sum::<u32>(), 1000);
        let o = odds();
        println!("back {:.4} lines {:.4} coins {:.4} harbour 1 in {:.1} beam 1 in {:.1}", o.back, o.from_lines, o.from_coins, 1.0 / o.harbour, 1.0 / o.beam);
        o.jackpots.iter().for_each(|j| println!("{} 1 in {:.1} back {:.4}", j.name, 1.0 / j.chance, j.back));
        assert!((0.93..0.96).contains(&o.back));
    }

    /// The worked-out odds have to match the machine itself.
    #[test]
    fn simulation_agrees() {
        let (o, n) = (odds(), 12_000_000u32);
        let mut rng = SmallRng::seed_from_u64(7);
        let (mut lines, mut rest, mut hits, mut short, mut harbour, mut beam, mut any) = (0u64, 0u64, 0u32, 0u32, 0u32, 0u32, [0u32; 4]);
        for _ in 0..n {
            let s = one(&mut rng);
            let l: u32 = s.wins.iter().map(|w| w.pays).sum();
            lines += l as u64;
            rest += (s.pays - l - s.jackpots[3] * GRAND) as u64;
            hits += (s.pays > 0) as u32;
            short += (s.pays > 0 && s.pays < 10) as u32;
            harbour += s.harbour.is_some() as u32;
            beam += s.wheel.is_some() as u32;
            (0..4).for_each(|i| any[i] += (s.jackpots[i] > 0) as u32);
        }
        let share = |x: f64| x / n as f64;
        println!("hits {:.4} short {:.4}", share(hits as f64), share(short as f64));
        let near = |got: f64, want: f64, by: f64| assert!((got / want - 1.0).abs() < by, "{got} {want}");
        near(share(lines as f64 / 10.0), o.from_lines, 0.01);
        near(share(rest as f64 / 10.0), o.back - o.from_lines - o.jackpots[0].back, 0.02);
        near(share(harbour as f64), o.harbour, 0.02);
        near(share(beam as f64), o.beam, 0.02);
        for (i, j) in [(3, 0), (2, 1), (1, 2), (0, 3)] {
            near(share(any[i] as f64), o.jackpots[j].chance, if i == 3 { 0.2 } else { 0.04 });
        }
        near(share(hits as f64), HITS, 0.01);
        near(share(short as f64), SHORT, 0.01);
    }

    #[test]
    fn a_shown_spin_adds_up() {
        let mut seen = [false; 3];
        for seed in 0..200_000 {
            let s = spin(seed);
            let mut total: u32 = s.wins.iter().map(|w| w.pays).sum();
            if let Some(h) = &s.harbour {
                let all: Vec<_> = h.rounds.iter().flatten().collect();
                let mut cells: Vec<_> = all.iter().map(|c| c.cell).collect();
                cells.sort();
                cells.dedup();
                assert_eq!(cells.len(), all.len());
                assert_eq!(h.grand, all.len() == CELLS);
                total += all.iter().map(|c| c.pays).sum::<u32>() + if h.grand { GRAND } else { 0 };
                seen[0] = true;
                seen[2] |= h.grand;
            }
            if let Some(w) = s.wheel {
                total += WHEEL[w];
                seen[1] = true;
            }
            assert_eq!(total, s.pays);
        }
        assert_eq!(seen, [true; 3]);
        assert!(run(1, 501).is_err() && run(1, 500).unwrap().len() == 500);
        let c = chase(3);
        assert!(c.found && c.jackpots[3] == 1);
    }
}
