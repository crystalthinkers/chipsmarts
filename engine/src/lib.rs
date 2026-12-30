//! Roulette rules, strategy definitions and the Monte Carlo simulator.

pub mod baccarat;
pub mod blackjack;
mod coach;
mod games;
pub mod holdem;
pub mod slot;
pub mod video;
pub use games::{game, GameReply, GameRequest};
pub use coach::{coach, play_on, Advice, Run};

use rand::{rngs::SmallRng, Rng, SeedableRng};
use serde::{Deserialize, Serialize};

const SESSIONS: usize = 2000;
const PATHS: usize = 40;
const SAMPLE_SPINS: usize = 14;
/// Smallest stake a table accepts, in dollars.
const MIN_STAKE: f64 = 1.0;
/// Pocket 37 is the double zero on an American wheel.
const DOUBLE_ZERO: usize = 37;
const REDS: [usize; 18] = [1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36];

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Wheel {
    European,
    /// Single zero, and even-money bets get half back when zero lands.
    French,
    American,
}

impl Wheel {
    fn pockets(self) -> usize {
        if self == Wheel::American { 38 } else { 37 }
    }
}

/// One part of the bet: what it covers and its share of the stake, in percent.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Leg {
    /// red, black, odd, even, low, high, dozen1-3, col1-3, six1-6 or n0-n36.
    /// American wheels also have n00 and first5 (0, 00, 1, 2, 3).
    /// Splits, streets, corners and six lines list their numbers: n17-20, n1-2-4-5.
    pub cover: String,
    pub share: f64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(tag = "op", rename_all = "lowercase")]
pub enum Step {
    Same,
    Reset,
    /// Change the last stake by this percentage.
    Percent { by: f64 },
    /// Change the last stake by this many opening bets.
    Units { by: f64 },
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "lowercase", rename_all_fields = "camelCase")]
pub enum Progression {
    Rules {
        on_loss: Step,
        on_win: Step,
        /// Return to the opening bet after this many wins in a row. 0 is never.
        reset_after_wins: u32,
        reset_after_losses: u32,
    },
    Fibonacci,
    Labouchere { line: Vec<f64> },
    /// Take the next step after each win, counted in opening bets. A loss or the last step starts again.
    Sequence { steps: Vec<f64> },
    /// Oscar's Grind: play until one opening bet ahead, raising the bet by one after each win.
    Grind,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum Stake {
    /// The opening bet is the dollar amount in the settings.
    Fixed,
    /// The opening bet is a percentage of the current bankroll.
    Percent { pct: f64 },
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Strategy {
    pub legs: Vec<Leg>,
    pub progression: Progression,
    pub stake: Stake,
    /// Leave once ahead by this share of the starting bankroll. 0 is never.
    pub stop_win_pct: f64,
    pub stop_loss_pct: f64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub wheel: Wheel,
    pub bankroll: f64,
    pub opening_bet: f64,
    pub table_limit: f64,
    pub spins: u32,
}

impl Default for Settings {
    fn default() -> Self {
        Settings { wheel: Wheel::European, bankroll: 1000.0, opening_bet: 10.0, table_limit: 500.0, spins: 200 }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Stats {
    /// Chance that a single spin makes a profit.
    pub win_chance: f64,
    /// Average share of each dollar bet that the house keeps.
    pub house_edge: f64,
    pub ahead: f64,
    pub behind: f64,
    pub broke: f64,
    pub average_wagered: f64,
    /// House edge times average amount wagered.
    pub average_cost: f64,
    pub low_finish: f64,
    pub median_finish: f64,
    pub high_finish: f64,
    /// Nine sessions in ten never bet more than this.
    pub top_bet: f64,
}

#[derive(Serialize)]
pub struct SampleSpin {
    pub pocket: String,
    pub stake: f64,
    pub net: f64,
    pub bankroll: f64,
}

#[derive(Serialize)]
pub struct Compared {
    pub key: &'static str,
    pub name: &'static str,
    pub stats: Stats,
}

#[derive(Serialize)]
pub struct Report {
    pub stats: Stats,
    /// [spin, bankroll] points for a handful of sessions.
    pub paths: Vec<Vec<(u32, f64)>>,
    pub sample: Vec<SampleSpin>,
    /// The classic systems at the same settings.
    pub compare: Vec<Compared>,
    /// This strategy on each wheel that offers its bets.
    pub wheels: Vec<Compared>,
}

#[derive(Serialize)]
pub struct Builtin {
    pub key: &'static str,
    pub name: &'static str,
    /// Which kind of system it is, for grouping in lists.
    pub group: &'static str,
    pub how: &'static str,
    /// A short run of play with real amounts.
    pub example: &'static str,
    pub verdict: &'static str,
    pub strategy: Strategy,
}

/// The numbers of a split, street, corner, six line or zero bet such as n1-2-4-5, if the table has it.
fn inside(name: &str) -> Option<Vec<usize>> {
    let list = name.strip_prefix('n')?;
    if !list.contains('-') {
        return None;
    }
    // Bets that touch a zero, for either wheel.
    match list {
        "0-1" | "0-2" | "0-3" | "0-1-2" | "0-2-3" | "0-1-2-3" => return list.split('-').map(|n| n.parse().ok()).collect(),
        "0-00" => return Some(vec![0, DOUBLE_ZERO]),
        "00-2" => return Some(vec![DOUBLE_ZERO, 2]),
        "00-3" => return Some(vec![DOUBLE_ZERO, 3]),
        "00-2-3" => return Some(vec![DOUBLE_ZERO, 2, 3]),
        "0-00-2" => return Some(vec![0, DOUBLE_ZERO, 2]),
        _ => {}
    }
    let numbers: Vec<usize> = list.split('-').map(|n| n.parse().ok()).collect::<Option<_>>()?;
    let first = numbers[0];
    if first == 0 || numbers.iter().any(|&n| n > 36) {
        return None;
    }
    let at = |steps: &[usize]| numbers.len() == steps.len() && numbers.iter().zip(steps).all(|(n, s)| *n == first + s);
    let row_start = first % 3 == 1;
    let has_next = first % 3 != 0;
    let legal = at(&[0, 3]) || (has_next && (at(&[0, 1]) || at(&[0, 1, 3, 4]))) || (row_start && (at(&[0, 1, 2]) || at(&[0, 1, 2, 3, 4, 5])));
    legal.then_some(numbers)
}

fn covers(name: &str, p: usize) -> bool {
    if let Some(numbers) = inside(name) {
        return numbers.contains(&p);
    }
    match name {
        "n0" => return p == 0,
        "n00" => return p == DOUBLE_ZERO,
        "first5" => return p <= 3 || p == DOUBLE_ZERO,
        _ => {}
    }
    if p == 0 || p == DOUBLE_ZERO {
        return false;
    }
    let tail = |prefix: &str| name.strip_prefix(prefix).and_then(|t| t.parse::<usize>().ok());
    match name {
        "red" => REDS.contains(&p),
        "black" => !REDS.contains(&p),
        "odd" => p % 2 == 1,
        "even" => p % 2 == 0,
        "low" => p <= 18,
        "high" => p >= 19,
        _ => {
            if let Some(n) = tail("dozen") {
                (p - 1) / 12 + 1 == n
            } else if let Some(n) = tail("col") {
                (p - 1) % 3 + 1 == n
            } else if let Some(n) = tail("six") {
                (p - 1) / 6 + 1 == n
            } else {
                tail("n") == Some(p)
            }
        }
    }
}

/// What a $1 bet returns, stake included, when the ball lands in a pocket.
fn leg_return(cover: &str, p: usize, wheel: Wheel) -> f64 {
    let size = (0..=DOUBLE_ZERO).filter(|&q| covers(cover, q)).count();
    if covers(cover, p) {
        // The five-number bet pays 6 to 1, less than its size implies.
        if size == 5 { 7.0 } else { 36.0 / size as f64 }
    } else if p == 0 && size == 18 && wheel == Wheel::French {
        0.5
    } else {
        0.0
    }
}

/// Net profit per dollar staked, for each pocket.
fn payouts(legs: &[Leg], wheel: Wheel) -> Vec<f64> {
    (0..wheel.pockets())
        .map(|p| {
            let back: f64 = legs
                .iter()
                .map(|l| l.share / 100.0 * leg_return(&l.cover, p, wheel))
                .sum();
            // Keep exact break-even spins at zero despite rounding.
            let net = back - 1.0;
            if net.abs() < 1e-9 { 0.0 } else { net }
        })
        .collect()
}

fn between(v: f64, lo: f64, hi: f64, what: &str) -> Result<(), String> {
    if v.is_finite() && v >= lo && v <= hi {
        Ok(())
    } else {
        Err(format!("{what} must be between {lo} and {hi}."))
    }
}

impl Settings {
    pub fn check(&self) -> Result<(), String> {
        between(self.bankroll, 10.0, 1e6, "Bankroll")?;
        between(self.opening_bet, 1.0, 1e5, "Opening bet")?;
        between(self.table_limit, 1.0, 1e6, "Table limit")?;
        between(self.spins as f64, 10.0, 1000.0, "Spins")?;
        if self.opening_bet > self.bankroll {
            return Err("The opening bet can't be larger than the bankroll.".into());
        }
        if self.opening_bet > self.table_limit {
            return Err("The opening bet can't be larger than the table limit.".into());
        }
        Ok(())
    }
}

impl Strategy {
    /// True when a bet uses the double zero.
    pub fn needs_american(&self) -> bool {
        self.legs.iter().any(|l| covers(&l.cover, DOUBLE_ZERO))
    }

    pub fn check_wheel(&self, wheel: Wheel) -> Result<(), String> {
        if self.needs_american() && wheel != Wheel::American {
            return Err("Bets on 00 need the American wheel. Change the wheel or the bet.".into());
        }
        // The 00 sits between these numbers and 0 on an American table.
        if wheel == Wheel::American && self.legs.iter().any(|l| matches!(l.cover.as_str(), "n0-3" | "n0-2-3" | "n0-1-2-3")) {
            return Err("An American table doesn't have that bet, because 00 sits beside 3. Change the wheel or the bet.".into());
        }
        Ok(())
    }

    pub fn check(&self) -> Result<(), String> {
        if self.legs.is_empty() || self.legs.len() > 10 {
            return Err("Choose between 1 and 10 places to bet.".into());
        }
        for l in &self.legs {
            between(l.share, 0.1, 100.0, "Each share of the bet")?;
            if !(0..=DOUBLE_ZERO).any(|p| covers(&l.cover, p)) {
                return Err("One of the bets isn't on the roulette table.".into());
            }
        }
        let total: f64 = self.legs.iter().map(|l| l.share).sum();
        if (total - 100.0).abs() > 0.05 {
            return Err(format!("The shares of your bet add up to {:.1}%. They need to total 100%.", total));
        }
        let step = |s: &Step| match s {
            Step::Percent { by } => between(*by, -95.0, 900.0, "Percentage change"),
            Step::Units { by } => between(*by, -100.0, 100.0, "Change in opening bets"),
            _ => Ok(()),
        };
        match &self.progression {
            Progression::Rules { on_loss, on_win, reset_after_wins, reset_after_losses } => {
                step(on_loss)?;
                step(on_win)?;
                between((*reset_after_wins).max(*reset_after_losses) as f64, 0.0, 100.0, "Streak length")?;
            }
            Progression::Labouchere { line } => {
                if line.is_empty() || line.len() > 20 {
                    return Err("The Labouchère line needs between 1 and 20 numbers.".into());
                }
                for &n in line {
                    between(n, 0.1, 100.0, "Each number in the line")?;
                }
            }
            Progression::Sequence { steps } => {
                if steps.is_empty() || steps.len() > 20 {
                    return Err("The steps need between 1 and 20 numbers.".into());
                }
                for &n in steps {
                    between(n, 0.1, 100.0, "Each step")?;
                }
            }
            Progression::Fibonacci | Progression::Grind => {}
        }
        if let Stake::Percent { pct } = self.stake {
            between(pct, 0.1, 100.0, "Bankroll percentage")?;
        }
        between(self.stop_win_pct, 0.0, 1000.0, "Stop-win percentage")?;
        between(self.stop_loss_pct, 0.0, 100.0, "Stop-loss percentage")
    }
}

/// Where a progression has got to. Stakes are counted in opening bets.
struct Progress<'a> {
    rule: &'a Progression,
    units: f64,
    wins: u32,
    losses: u32,
    fib: (f64, f64),
    line: Vec<f64>,
    /// Position in a sequence.
    at: usize,
    /// Profit since the last fresh start, for Oscar's Grind.
    up: f64,
}

fn opening_line(line: &[f64]) -> Vec<f64> {
    // Scale the line so that its first bet is exactly one opening bet.
    let first = if line.len() > 1 { line[0] + line[line.len() - 1] } else { line[0] };
    line.iter().map(|n| n / first).collect()
}

impl<'a> Progress<'a> {
    fn new(rule: &'a Progression) -> Self {
        let line = if let Progression::Labouchere { line } = rule { opening_line(line) } else { vec![] };
        Progress { rule, units: 1.0, wins: 0, losses: 0, fib: (0.0, 1.0), line, at: 0, up: 0.0 }
    }

    fn stake(&self) -> f64 {
        match self.rule {
            Progression::Rules { .. } | Progression::Grind => self.units,
            Progression::Sequence { steps } => steps[self.at],
            Progression::Fibonacci => self.fib.1,
            Progression::Labouchere { .. } => match self.line.as_slice() {
                [one] => *one,
                [first, .., last] => first + last,
                [] => 1.0,
            },
        }
    }

    /// Moves on after a spin. Both amounts are counted in opening bets.
    fn advance(&mut self, net: f64, staked: f64) {
        let won = net > 0.0;
        match self.rule {
            Progression::Rules { on_loss, on_win, reset_after_wins, reset_after_losses } => {
                if won {
                    self.wins += 1;
                    self.losses = 0;
                } else {
                    self.losses += 1;
                    self.wins = 0;
                }
                let next = match if won { on_win } else { on_loss } {
                    Step::Same => staked,
                    Step::Reset => 1.0,
                    Step::Percent { by } => staked * (1.0 + by / 100.0),
                    Step::Units { by } => staked + by,
                };
                self.units = next.clamp(1.0, 1e9);
                let (streak, limit) = if won { (&mut self.wins, *reset_after_wins) } else { (&mut self.losses, *reset_after_losses) };
                if limit > 0 && *streak >= limit {
                    *streak = 0;
                    self.units = 1.0;
                }
            }
            Progression::Fibonacci => {
                let back = |(a, b): (f64, f64)| if a < 1.0 { (0.0, 1.0) } else { (b - a, a) };
                let (a, b) = self.fib;
                self.fib = if won { back(back((a, b))) } else if b < 1e12 { (b, a + b) } else { (a, b) };
            }
            Progression::Labouchere { line } => {
                if won {
                    self.line.pop();
                    if !self.line.is_empty() {
                        self.line.remove(0);
                    }
                    if self.line.is_empty() {
                        self.line = opening_line(line);
                    }
                } else {
                    self.line.push(staked);
                }
            }
            Progression::Sequence { steps } => self.at = if won { (self.at + 1) % steps.len() } else { 0 },
            Progression::Grind => {
                self.up += net;
                self.wins = 0;
                if self.up >= 1.0 - 1e-9 {
                    self.wins = 1; // Marks a finished round.
                    self.up = 0.0;
                    self.units = 1.0;
                } else {
                    // Never bet more than it takes to finish one opening bet ahead.
                    self.units = if won { (staked + 1.0).min(1.0 - self.up) } else { staked }.max(1.0);
                }
            }
        }
    }
}

struct Outcome {
    bankroll: f64,
    wagered: f64,
    top: f64,
    broke: bool,
}

fn session(s: &Strategy, o: &Settings, pay: &[f64], rng: &mut SmallRng, mut each: impl FnMut(u32, usize, f64, f64, f64)) -> Outcome {
    let mut out = Outcome { bankroll: o.bankroll, wagered: 0.0, top: 0.0, broke: false };
    let mut progress = Progress::new(&s.progression);
    let ceiling = if s.stop_win_pct > 0.0 { o.bankroll * (1.0 + s.stop_win_pct / 100.0) } else { f64::INFINITY };
    let floor = if s.stop_loss_pct > 0.0 { o.bankroll * (1.0 - s.stop_loss_pct / 100.0) } else { f64::NEG_INFINITY };
    let cannot_open = |b: f64| b < if matches!(s.stake, Stake::Fixed) { o.opening_bet } else { MIN_STAKE };
    for spin in 1..=o.spins {
        if cannot_open(out.bankroll) || out.bankroll >= ceiling || out.bankroll <= floor {
            break;
        }
        let base = match s.stake {
            Stake::Fixed => o.opening_bet,
            Stake::Percent { pct } => (out.bankroll * pct / 100.0).max(MIN_STAKE),
        };
        let stake = (progress.stake() * base).max(MIN_STAKE).min(o.table_limit).min(out.bankroll);
        let pocket = rng.random_range(0..pay.len());
        let net = stake * pay[pocket];
        out.bankroll += net;
        out.wagered += stake;
        out.top = out.top.max(stake);
        if net != 0.0 {
            progress.advance(net / base, stake / base);
        }
        each(spin, pocket, stake, net, out.bankroll);
    }
    out.broke = cannot_open(out.bankroll);
    out
}

fn stats(s: &Strategy, o: &Settings, pay: &[f64], rng: &mut SmallRng) -> Stats {
    let n = SESSIONS as f64;
    let runs: Vec<Outcome> = (0..SESSIONS).map(|_| session(s, o, pay, rng, |_, _, _, _, _| {})).collect();
    let share = |f: &dyn Fn(&Outcome) -> bool| runs.iter().filter(|r| f(r)).count() as f64 / n;
    let ahead = share(&|r| r.bankroll > o.bankroll + 1e-6);
    let broke = share(&|r| r.broke);
    let sorted = |f: &dyn Fn(&Outcome) -> f64| {
        let mut v: Vec<f64> = runs.iter().map(f).collect();
        v.sort_by(f64::total_cmp);
        v
    };
    let (finish, tops) = (sorted(&|r| r.bankroll), sorted(&|r| r.top));
    let at = |v: &[f64], q: f64| v[(q * (n - 1.0)) as usize];
    let average_wagered = runs.iter().map(|r| r.wagered).sum::<f64>() / n;
    let house_edge = -pay.iter().sum::<f64>() / pay.len() as f64;
    Stats {
        win_chance: pay.iter().filter(|&&r| r > 0.0).count() as f64 / pay.len() as f64,
        house_edge,
        ahead,
        broke,
        behind: (1.0 - ahead - broke).max(0.0),
        average_wagered,
        average_cost: house_edge * average_wagered,
        low_finish: at(&finish, 0.1),
        median_finish: at(&finish, 0.5),
        high_finish: at(&finish, 0.9),
        top_bet: at(&tops, 0.9),
    }
}

fn quick_stats(s: &Strategy, o: &Settings, rng: &mut SmallRng) -> Stats {
    stats(s, o, &payouts(&s.legs, o.wheel), rng)
}

/// Checks that a strategy and its settings are valid and fit together.
pub fn check(s: &Strategy, o: &Settings) -> Result<(), String> {
    o.check()?;
    s.check()?;
    s.check_wheel(o.wheel)
}

/// Results at the standard settings, so that saved strategies can be compared fairly.
pub fn standard_stats(s: &Strategy, seed: u64) -> Stats {
    // Bets on 00 can only be tested on an American wheel.
    let wheel = if s.needs_american() { Wheel::American } else { Wheel::European };
    quick_stats(s, &Settings { wheel, ..Settings::default() }, &mut SmallRng::seed_from_u64(seed))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BetSize {
    pub opening_bet: f64,
    pub stats: Stats,
}

/// The same strategy with different opening bets, to help size bets to a bankroll.
pub fn bet_sizes(s: &Strategy, o: &Settings, openings: &[f64], seed: u64) -> Result<Vec<BetSize>, String> {
    if openings.is_empty() || openings.len() > 8 {
        return Err("Compare between 1 and 8 opening bets.".into());
    }
    let mut rng = SmallRng::seed_from_u64(seed);
    openings
        .iter()
        .map(|&opening_bet| {
            let o = Settings { opening_bet, table_limit: o.table_limit.max(opening_bet), ..o.clone() };
            check(s, &o)?;
            Ok(BetSize { opening_bet, stats: quick_stats(s, &o, &mut rng) })
        })
        .collect()
}

pub fn simulate(s: &Strategy, o: &Settings, seed: u64) -> Report {
    let pay = payouts(&s.legs, o.wheel);
    let mut rng = SmallRng::seed_from_u64(seed);
    let every = (o.spins / 120).max(1);
    let paths = (0..PATHS)
        .map(|_| {
            let mut path = vec![(0, o.bankroll)];
            let mut last = (0, o.bankroll);
            session(s, o, &pay, &mut rng, |spin, _, _, _, b| {
                last = (spin, b.round());
                if spin % every == 0 {
                    path.push(last);
                }
            });
            if path[path.len() - 1].0 != last.0 {
                path.push(last);
            }
            path
        })
        .collect();
    let mut sample = vec![];
    session(s, o, &pay, &mut rng, |_, p, stake, net, bankroll| {
        if sample.len() < SAMPLE_SPINS {
            let pocket = if p == DOUBLE_ZERO { "00".to_string() } else { p.to_string() };
            sample.push(SampleSpin { pocket, stake, net, bankroll });
        }
    });
    let compare = builtins().into_iter().filter(|b| b.strategy.check_wheel(o.wheel).is_ok()).map(|b| Compared { key: b.key, name: b.name, stats: quick_stats(&b.strategy, o, &mut rng) }).collect();
    let wheels = [("european", "European, one zero", Wheel::European), ("french", "French, half back on zero", Wheel::French), ("american", "American, 0 and 00", Wheel::American)]
        .into_iter()
        .filter(|(_, _, wheel)| s.check_wheel(*wheel).is_ok())
        .map(|(key, name, wheel)| Compared { key, name, stats: quick_stats(s, &Settings { wheel, ..o.clone() }, &mut rng) })
        .collect();
    Report { stats: stats(s, o, &pay, &mut rng), paths, sample, compare, wheels }
}

pub fn builtins() -> Vec<Builtin> {
    use Step::*;
    let leg = |cover: &str, share| Leg { cover: cover.into(), share };
    let make = |legs, progression| Strategy { legs, progression, stake: Stake::Fixed, stop_win_pct: 0.0, stop_loss_pct: 0.0 };
    let rules = |on_loss, on_win, reset_after_wins| Progression::Rules { on_loss, on_win, reset_after_wins, reset_after_losses: 0 };
    let red = || vec![leg("red", 100.0)];
    vec![
        Builtin {
            key: "flat",
            name: "Flat betting",
            group: "Same bet every spin",
            how: "Bet the same amount every spin, whatever happens.",
            example: "Win or lose: $10, $10, $10, $10.",
            verdict: "The cheapest and calmest way to play. Your bankroll lasts longest, but there are no dramatic recoveries.",
            strategy: make(red(), rules(Same, Same, 0)),
        },
        Builtin {
            key: "number",
            name: "Single number",
            group: "Same bet every spin",
            how: "Put the same flat bet on one number every spin.",
            example: "$10 on 17 pays $350 when it lands, about once in 37 spins.",
            verdict: "Long dry spells broken by a 35 to 1 payout, at the same edge per dollar as red or black on a European wheel.",
            strategy: make(vec![leg("n17", 100.0)], rules(Same, Same, 0)),
        },
        Builtin {
            key: "martingale",
            name: "Martingale",
            group: "Raise after a loss",
            how: "Double your bet after every loss. After a win, go back to the opening bet.",
            example: "Lose $10, lose $20, win $40: you're $10 up. Back to $10.",
            verdict: "Wins a little on most short sessions, then gives it all back in one bad run. The table limit is what breaks it.",
            strategy: make(red(), rules(Percent { by: 100.0 }, Reset, 0)),
        },
        Builtin {
            key: "dalembert",
            name: "D'Alembert",
            group: "Raise after a loss",
            how: "Raise your bet by one opening bet after a loss. Lower it by one after a win.",
            example: "Lose $10, lose $20, win $30: next bet $20.",
            verdict: "A gentler climb than doubling. It relies on wins and losses evening out, which the wheel never promises.",
            strategy: make(red(), rules(Units { by: 1.0 }, Units { by: -1.0 }, 0)),
        },
        Builtin {
            key: "fibonacci",
            name: "Fibonacci",
            group: "Raise after a loss",
            how: "Move one step along 1, 1, 2, 3, 5, 8, 13 after a loss. Move back two steps after a win.",
            example: "Lose $10, $10, $20 and $30, win $50: next bet $20.",
            verdict: "Climbs slower than the Martingale, but one win no longer recovers everything you lost.",
            strategy: make(red(), Progression::Fibonacci),
        },
        Builtin {
            key: "labouchere",
            name: "Labouchère",
            group: "Raise after a loss",
            how: "Write a line such as 1, 2, 3, 4 and bet the sum of the two ends. Cross both off after a win. Add the lost bet to the end after a loss.",
            example: "Line $2, $4, $6, $8: bet $10. Win, and $4, $6 is left: bet $10 again.",
            verdict: "Finishing the line wins its total. Long losing runs stretch the line and push the bets up quickly.",
            strategy: make(red(), Progression::Labouchere { line: vec![1.0, 2.0, 3.0, 4.0] }),
        },
        Builtin {
            key: "paroli",
            name: "Paroli",
            group: "Raise after a win",
            how: "Double your bet after each win. Go back to the opening bet after a loss, or after three wins in a row.",
            example: "Win $10, $20 and $40: you're $70 up. Back to $10.",
            verdict: "The Martingale turned around. Losses stay small and a streak pays seven times the opening bet, but streaks of three are uncommon.",
            strategy: make(red(), rules(Reset, Percent { by: 100.0 }, 3)),
        },
        Builtin {
            key: "steps",
            name: "1-3-2-6",
            group: "Raise after a win",
            how: "Bet 1, 3, 2, then 6 opening bets, moving on after each win. Start again after a loss or after all four.",
            example: "Win $10, $30, $20 and $60: you're $120 up. Back to $10.",
            verdict: "After two wins in a row, the round can't end behind. All four in a row happens about once in 18 tries.",
            strategy: make(red(), Progression::Sequence { steps: vec![1.0, 3.0, 2.0, 6.0] }),
        },
        Builtin {
            key: "contra",
            name: "Reverse D'Alembert",
            group: "Raise after a win",
            how: "Raise your bet by one opening bet after a win. Lower it by one after a loss.",
            example: "Win $10, win $20, lose $30: next bet $20.",
            verdict: "Bets grow only while you're winning, so losing runs stay cheap. The last, biggest bet of a streak always loses.",
            strategy: make(red(), rules(Units { by: -1.0 }, Units { by: 1.0 }, 0)),
        },
        Builtin {
            key: "oscar",
            name: "Oscar's Grind",
            group: "Raise after a win",
            how: "Aim to win one opening bet per round. Keep the same bet after a loss and raise it by one after a win.",
            example: "Lose $10, lose $10, win $10, win $20: you're $10 up. Start a new round.",
            verdict: "Most rounds end with a small win. A bad round can drag on, with bets that keep growing.",
            strategy: make(red(), Progression::Grind),
        },
        Builtin {
            key: "dozens",
            name: "Two dozens",
            group: "Cover more numbers",
            how: "Split a flat stake between the first and second dozens.",
            example: "$10 on each: 1 to 24 wins $10, anything else loses $20.",
            verdict: "Wins about two spins in three. Each loss costs what two wins earned.",
            strategy: make(vec![leg("dozen1", 50.0), leg("dozen2", 50.0)], rules(Same, Same, 0)),
        },
        Builtin {
            key: "column",
            name: "Black and a column",
            group: "Cover more numbers",
            how: "Put 60% on black and 40% on the third column, which is mostly red.",
            example: "$12 on black and $8 on the column: 26 numbers win, 4 of them pay $28.",
            verdict: "Covers 26 of the 37 pockets. The other 11 take the whole stake, five times a usual win.",
            strategy: make(vec![leg("black", 60.0), leg("col3", 40.0)], rules(Same, Same, 0)),
        },
        Builtin {
            key: "bond",
            name: "James Bond",
            group: "Cover more numbers",
            how: "Split a flat stake three ways: 70% on 19 to 36, 25% on 13 to 18, and 5% on zero.",
            example: "$14, $5 and $1: 19 to 36 wins $8, 13 to 18 wins $10, zero wins $16.",
            verdict: "Covers 25 of the 37 pockets, so you win about two spins in three. Any number from 1 to 12 takes the whole stake.",
            strategy: make(vec![leg("high", 70.0), leg("six3", 25.0), leg("n0", 5.0)], rules(Same, Same, 0)),
        },
        Builtin {
            key: "romanosky",
            name: "Romanosky",
            group: "Cover more numbers",
            how: "Bet three chips on each of two dozens and one chip on each of two corners.",
            example: "Eight $3 chips: 32 numbers win $3, the other 5 lose $24.",
            verdict: "Wins 86% of spins, one chip at a time. A single miss takes back eight wins.",
            strategy: make(vec![leg("dozen1", 37.5), leg("dozen2", 37.5), leg("n25-26-28-29", 12.5), leg("n32-33-35-36", 12.5)], rules(Same, Same, 0)),
        },
        Builtin {
            key: "voisins",
            name: "Neighbours of zero",
            group: "French wheel bets",
            how: "Cover the 17 pockets around zero with nine chips. Croupiers call it voisins du zéro.",
            example: "Nine $2 chips: 0, 2 and 3 win $30, and the other 14 numbers win $18.",
            verdict: "One bet on almost half the wheel. European tables only, because it uses 0, 2 and 3 together.",
            strategy: make([("n0-2-3", 2.0), ("n4-7", 1.0), ("n12-15", 1.0), ("n18-21", 1.0), ("n19-22", 1.0), ("n32-35", 1.0), ("n25-26-28-29", 2.0)].map(|(cover, chips)| leg(cover, chips * 100.0 / 9.0)).to_vec(), rules(Same, Same, 0)),
        },
        Builtin {
            key: "tiers",
            name: "Third of the wheel",
            group: "French wheel bets",
            how: "Cover the 12 pockets opposite zero with six splits. Croupiers call it tiers du cylindre.",
            example: "Six $3 chips: any of the 12 numbers wins $36.",
            verdict: "Pays 2 to 1 on a third of the wheel, exactly like a dozen, only the numbers sit together.",
            strategy: make(["n5-8", "n10-11", "n13-16", "n23-24", "n27-30", "n33-36"].map(|cover| leg(cover, 100.0 / 6.0)).to_vec(), rules(Same, Same, 0)),
        },
        Builtin {
            key: "orphelins",
            name: "Orphans",
            group: "French wheel bets",
            how: "Cover the 8 pockets the other two wheel bets leave out, with five chips. Croupiers call it orphelins.",
            example: "Five $4 chips: 1 wins $124, 17 wins $124, the other six win $52.",
            verdict: "Wins about one spin in five and pays well when it does.",
            strategy: make(["n1", "n6-9", "n14-17", "n17-20", "n31-34"].map(|cover| leg(cover, 20.0)).to_vec(), rules(Same, Same, 0)),
        },
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    fn get(key: &str) -> Strategy {
        builtins().into_iter().find(|b| b.key == key).unwrap().strategy
    }

    fn edge(key: &str, wheel: Wheel) -> f64 {
        let pay = payouts(&get(key).legs, wheel);
        -pay.iter().sum::<f64>() / pay.len() as f64
    }

    /// Stakes for a fixed run of results.
    fn stakes(key: &str, results: &[bool]) -> Vec<f64> {
        let s = get(key);
        let mut p = Progress::new(&s.progression);
        results
            .iter()
            .map(|&won| {
                let x = p.stake();
                p.advance(if won { x } else { -x }, x);
                (x * 100.0).round() / 100.0
            })
            .collect()
    }

    #[test]
    fn house_edges_match_the_published_odds() {
        for (key, wheel, want) in [
            ("flat", Wheel::European, 1.0 / 37.0),
            ("flat", Wheel::French, 0.5 / 37.0),
            ("flat", Wheel::American, 2.0 / 38.0),
            ("number", Wheel::European, 1.0 / 37.0),
            ("number", Wheel::French, 1.0 / 37.0),
            ("bond", Wheel::European, 1.0 / 37.0),
            ("bond", Wheel::American, 2.0 / 38.0),
        ] {
            assert!((edge(key, wheel) - want).abs() < 1e-12, "{key} {wheel:?}");
        }
    }

    #[test]
    fn double_zero_bets_match_the_american_table() {
        for (cover, want) in [("n00", 2.0 / 38.0), ("first5", 3.0 / 38.0)] {
            let mut s = get("flat");
            s.legs = vec![Leg { cover: cover.into(), share: 100.0 }];
            let pay = payouts(&s.legs, Wheel::American);
            assert_eq!(pay.len(), 38);
            assert!((-pay.iter().sum::<f64>() / 38.0 - want).abs() < 1e-12, "{cover}");
            s.check().unwrap();
            assert!(s.check_wheel(Wheel::American).is_ok());
            assert!(s.check_wheel(Wheel::European).is_err());
        }
    }

    #[test]
    fn progressions_follow_their_rules() {
        let run = [false, false, false, true, true, false, true];
        assert_eq!(stakes("martingale", &run), [1., 2., 4., 8., 1., 1., 2.]);
        assert_eq!(stakes("dalembert", &run), [1., 2., 3., 4., 3., 2., 3.]);
        assert_eq!(stakes("fibonacci", &run), [1., 1., 2., 3., 1., 1., 1.]);
        assert_eq!(stakes("labouchere", &run), [1., 1.2, 1.4, 1.6, 1.6, 1.6, 2.2]);
        assert_eq!(stakes("paroli", &[true, true, true, true, false]), [1., 2., 4., 1., 2.]);
        assert_eq!(stakes("steps", &[true, true, false, true, true, true, true, true]), [1., 3., 2., 1., 3., 2., 6., 1.]);
        assert_eq!(stakes("contra", &[true, true, false, false, false]), [1., 2., 3., 2., 1.]);
        // Four losses, then wins of 1 and 2, then 2 is enough to finish one ahead.
        assert_eq!(stakes("oscar", &[false, false, false, false, true, true, true, false]), [1., 1., 1., 1., 1., 2., 2., 1.]);
    }

    #[test]
    fn every_cover_has_the_right_size() {
        for (names, size) in [(vec!["red", "black", "odd", "even", "low", "high"], 18), (vec!["dozen1", "dozen3", "col1", "col3"], 12), (vec!["six1", "six6"], 6), (vec!["n0", "n36"], 1), (vec!["n37", "col4", "nope", "six0"], 0)] {
            for name in names {
                assert_eq!((0..37).filter(|&p| covers(name, p)).count(), size, "{name}");
            }
        }
    }

    #[test]
    fn simulated_results_agree_with_the_edge() {
        let o = Settings { bankroll: 1e6, ..Settings::default() };
        let s = get("flat");
        let pay = payouts(&s.legs, o.wheel);
        let mut rng = SmallRng::seed_from_u64(7);
        let (mut net, mut bet) = (0.0, 0.0);
        for _ in 0..20_000 {
            let r = session(&s, &o, &pay, &mut rng, |_, _, _, _, _| {});
            net += r.bankroll - o.bankroll;
            bet += r.wagered;
        }
        assert!((net / bet + 1.0 / 37.0).abs() < 0.003, "{}", net / bet);
    }

    #[test]
    fn stakes_respect_limits_and_percentages_total_one() {
        let o = Settings::default();
        for b in builtins() {
            b.strategy.check().unwrap();
            let st = quick_stats(&b.strategy, &o, &mut SmallRng::seed_from_u64(3));
            assert!((st.ahead + st.behind + st.broke - 1.0).abs() < 1e-9, "{}", b.key);
            assert!(st.top_bet <= o.table_limit);
        }
    }

    #[test]
    fn stop_rules_end_the_session() {
        let mut s = get("flat");
        s.stop_loss_pct = 10.0;
        s.stop_win_pct = 10.0;
        let o = Settings { spins: 1000, ..Settings::default() };
        let mut rng = SmallRng::seed_from_u64(1);
        let pay = payouts(&s.legs, o.wheel);
        for _ in 0..200 {
            let r = session(&s, &o, &pay, &mut rng, |_, _, _, _, _| {});
            assert!((900.0..=1100.0).contains(&r.bankroll));
        }
    }

    #[test]
    fn compares_the_wheels_a_strategy_can_use() {
        let r = simulate(&get("flat"), &Settings::default(), 5);
        let chance: Vec<f64> = r.wheels.iter().map(|w| w.stats.win_chance).collect();
        assert_eq!(chance, [18.0 / 37.0, 18.0 / 37.0, 18.0 / 38.0]);
        let mut s = get("flat");
        s.legs[0].cover = "n00".into();
        let r = simulate(&s, &Settings { wheel: Wheel::American, ..Settings::default() }, 5);
        assert_eq!(r.wheels.iter().map(|w| w.key).collect::<Vec<_>>(), ["american"]);
    }

    #[test]
    fn bigger_bets_go_broke_more_often() {
        let sizes = bet_sizes(&get("martingale"), &Settings::default(), &[5.0, 10.0, 50.0], 9).unwrap();
        assert!(sizes[0].stats.broke < sizes[1].stats.broke && sizes[1].stats.broke < sizes[2].stats.broke);
        assert!(bet_sizes(&get("flat"), &Settings::default(), &[5000.0], 9).is_err());
        assert!(bet_sizes(&get("flat"), &Settings::default(), &[], 9).is_err());
    }

    #[test]
    fn inside_bets_follow_the_layout() {
        let numbers: Vec<String> = std::iter::once("0".to_string()).chain(std::iter::once("00".into())).chain((1..=36).map(|n| n.to_string())).collect();
        let mut pairs = 0;
        for (i, a) in numbers.iter().enumerate() {
            pairs += numbers[i + 1..].iter().filter(|b| inside(&format!("n{a}-{b}")).is_some()).count();
        }
        // 57 splits between numbers, 5 on a zero, and 0 with 00.
        assert_eq!(pairs, 57 + 5 + 1);
        for ok in ["n1-2-3", "n34-35-36", "n1-2-4-5", "n32-33-35-36", "n31-32-33-34-35-36", "n4-5-6-7-8-9"] {
            assert!(inside(ok).is_some(), "{ok}");
        }
        for bad in ["n3-4", "n1-3", "n36-39", "n2-3-4", "n3-4-6-7", "n34-35-37-38", "n2-3-4-5-6-7", "n1-", "n2-1", "n1-1"] {
            assert!(inside(bad).is_none() && !(0..38).any(|p| covers(bad, p)), "{bad}");
        }
        let edge = |cover: &str, wheel| {
            let legs = [Leg { cover: cover.into(), share: 100.0 }];
            let pay = payouts(&legs, wheel);
            -pay.iter().sum::<f64>() / pay.len() as f64
        };
        for cover in ["n17-20", "n1-2-3", "n1-2-4-5", "n13-14-15-16-17-18", "n0-1-2"] {
            assert!((edge(cover, Wheel::European) - 1.0 / 37.0).abs() < 1e-12, "{cover}");
            assert!((edge(cover, Wheel::American) - 2.0 / 38.0).abs() < 1e-12, "{cover}");
        }
        let mut s = get("flat");
        s.legs[0].cover = "n0-1-2-3".into();
        assert!(s.check_wheel(Wheel::European).is_ok() && s.check_wheel(Wheel::American).is_err());
    }

    #[test]
    fn systems_that_cover_the_table_win_on_the_right_numbers() {
        for (key, wins) in [("dozens", 24), ("column", 26), ("bond", 25), ("romanosky", 32), ("voisins", 17), ("tiers", 12), ("orphelins", 8)] {
            let pay = payouts(&get(key).legs, Wheel::European);
            assert_eq!(pay.iter().filter(|&&p| p > 0.0).count(), wins, "{key}");
            assert!((edge(key, Wheel::European) - 1.0 / 37.0).abs() < 1e-9, "{key}");
        }
        // An American table has no 0, 2, 3 bet, so that system is left out of its comparison.
        let r = simulate(&get("flat"), &Settings { wheel: Wheel::American, ..Settings::default() }, 5);
        assert!(r.compare.iter().all(|c| c.key != "voisins") && r.compare.len() == builtins().len() - 1);
    }

    #[test]
    fn bad_input_is_refused() {
        let mut s = get("bond");
        s.legs[0].share = 60.0;
        assert!(s.check().unwrap_err().contains("100%"));
        s.legs = vec![Leg { cover: "n99".into(), share: 100.0 }];
        assert!(s.check().is_err());
        assert!(Settings { spins: 1_000_000, ..Settings::default() }.check().is_err());
    }
}
