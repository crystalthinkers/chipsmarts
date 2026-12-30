//! Video poker, Jacks or Better: five cards, keep what you like, draw once.

use rand::{rngs::SmallRng, Rng, SeedableRng};
use serde::Serialize;
use std::sync::OnceLock;

/// Weakest first. A win starts at a pair of jacks.
const NAMES: [&str; 10] = ["Nothing", "Jacks or better", "Two pair", "Three of a kind", "Straight", "Flush", "Full house", "Four of a kind", "Straight flush", "Royal flush"];
/// What each hand pays for one bet. Machines differ in what the full house and flush pay.
const FULL: [i32; 10] = [0, 1, 2, 3, 4, 6, 9, 25, 50, 800];
const SHORT: [i32; 10] = [0, 1, 2, 3, 4, 5, 8, 25, 50, 800];

/// How often perfect play ends with each hand, for each pay table. A test counts these.
const CHANCES: [[f64; 10]; 2] = [
    [0.5454346692, 0.2145850311, 0.1292789025, 0.0744486986, 0.0112293672, 0.0110145110, 0.0115122073, 0.0023625457, 0.0001093091, 0.0000247583],
    [0.5450223901, 0.2150706432, 0.1292984097, 0.0744627457, 0.0112351247, 0.0109015624, 0.0115136770, 0.0023628886, 0.0001076643, 0.0000248944],
];

#[derive(Serialize)]
pub struct Table {
    pub names: [&'static str; 10],
    pub pays: [i32; 10],
    pub chances: [f64; 10],
    /// Share of each bet paid back with perfect play.
    pub back: f64,
}

pub fn table(short: bool) -> Table {
    let (pays, chances) = (*pays(short), CHANCES[short as usize]);
    Table { names: NAMES, pays, chances, back: pays.iter().zip(chances).map(|(p, c)| *p as f64 * c).sum() }
}

fn pays(short: bool) -> &'static [i32; 10] {
    if short { &SHORT } else { &FULL }
}

/// Cards taken so far: counts by rank, matching pairs, ranks seen, and the suits still possible for a flush.
#[derive(Clone, Copy)]
struct Part {
    counts: u64,
    pairs: u8,
    ranks: u16,
    suits: u8,
}
const EMPTY: Part = Part { counts: 0, pairs: 0, ranks: 0, suits: 15 };

impl Part {
    #[inline]
    fn with(self, card: u8) -> Part {
        let r = card % 13;
        Part { counts: self.counts + (1 << (4 * r)), pairs: self.pairs + ((self.counts >> (4 * r)) & 15) as u8, ranks: self.ranks | 1 << r, suits: self.suits & (1 << (card / 13)) }
    }
    /// The kind of hand five cards make.
    #[inline]
    fn kind(self) -> usize {
        match self.pairs {
            // Two of a jack, queen, king or ace.
            1 => ((self.counts >> 36) & 0x2222 != 0) as usize,
            2 => 2,
            3 => 3,
            4 => 6,
            6 => 7,
            _ => {
                let low = self.ranks.trailing_zeros();
                let straight = self.ranks >> low == 31 || self.ranks == 0b1_0000_0000_1111;
                match (straight, self.suits != 0) {
                    (true, true) if low == 8 => 9,
                    (true, true) => 8,
                    (false, true) => 5,
                    (true, false) => 4,
                    _ => 0,
                }
            }
        }
    }
}

fn draw(part: Part, deck: &[u8], n: usize, out: &mut [u64; 10]) {
    if n == 0 {
        out[part.kind()] += 1;
        return;
    }
    for i in 0..=deck.len() - n {
        draw(part.with(deck[i]), &deck[i + 1..], n - 1, out);
    }
}

#[derive(Debug, Serialize)]
pub struct Hold {
    /// Which of the five cards to keep.
    pub keep: [bool; 5],
    /// Average paid back per bet, counting the bet itself.
    pub back: f64,
    /// Chance of ending with a paying hand.
    pub win: f64,
}

#[derive(Debug, Serialize)]
pub struct Advice {
    pub hand: &'static str,
    pub kind: usize,
    /// All 32 choices, best first.
    pub holds: Vec<Hold>,
    pub why: String,
    /// Chance of each hand after the best choice, weakest first.
    pub chances: [f64; 10],
}

fn valid(cards: &[u8]) -> bool {
    cards.len() == 5 && cards.iter().enumerate().all(|(i, c)| *c < 52 && !cards[..i].contains(c))
}

/// Exact odds for every way to play a hand, over every possible draw.
pub fn advise(cards: &[u8], short: bool) -> Result<Advice, String> {
    if !valid(cards) {
        return Err("Those cards aren't a valid hand.".into());
    }
    let deck: Vec<u8> = (0..52).filter(|c| !cards.contains(c)).collect();
    let table = pays(short);
    let mut all: Vec<(Hold, [f64; 10])> = (0..32u8).map(|mask| {
        let keep = std::array::from_fn(|i| mask >> i & 1 == 1);
        let part = (0..5).filter(|i| keep[*i]).fold(EMPTY, |p, i| p.with(cards[i]));
        let mut out = [0; 10];
        draw(part, &deck, 5 - mask.count_ones() as usize, &mut out);
        let n = out.iter().sum::<u64>() as f64;
        let chances = out.map(|x| x as f64 / n);
        (Hold { keep, back: chances.iter().zip(table).map(|(c, p)| c * *p as f64).sum(), win: 1.0 - chances[0] }, chances)
    }).collect();
    all.sort_by(|a, b| b.0.back.total_cmp(&a.0.back));
    let kind = cards.iter().fold(EMPTY, |p, c| p.with(*c)).kind();
    let chances = all[0].1;
    let kept: Vec<u8> = (0..5).filter(|i| all[0].0.keep[*i]).map(|i| cards[i]).collect();
    Ok(Advice { hand: NAMES[kind], kind, why: why(&kept, kind, table), chances, holds: all.into_iter().map(|a| a.0).collect() })
}

fn why(kept: &[u8], kind: usize, table: &[i32; 10]) -> String {
    let part = kept.iter().fold(EMPTY, |p, c| p.with(*c));
    let n = kept.len();
    let suited = n > 1 && part.suits != 0;
    let royal = suited && part.ranks >> 8 << 8 == part.ranks;
    // Ranks that fit inside one straight, with an ace high or low.
    let near = |m: u16| 16 - m.leading_zeros() - m.trailing_zeros() <= 5;
    let run = part.pairs == 0 && n > 0 && (near(part.ranks) || near((part.ranks & 0xfff) << 1 | part.ranks >> 12));
    match (n, part.pairs) {
        (5, _) => format!("You already have {}. Keep all five cards.", article(kind)),
        (0, _) => "Nothing here is worth keeping, so five new cards give you the best chance.".into(),
        (4, 0) if royal => format!("You're one card from a royal flush, which pays {} times your bet.", table[9]),
        (4, 0) if suited && run => "You're one card from a straight flush, and any card of the suit still makes a flush.".into(),
        (4, 0) if suited => format!("You're one card from a flush, and 9 of the 47 cards left complete it for {} times your bet.", table[5]),
        (4, 0) => "You're one card from a straight.".into(),
        (4, 2) => "Two pair already pays, and 4 of the 47 cards left turn it into a full house.".into(),
        (3, 3) | (4, 3) => "Three of a kind already pays. Two new cards could make a full house or four of a kind.".into(),
        (4, 6) => "Four of a kind can't get better.".into(),
        (2, 1) | (3, 1) if (part.counts >> 36) & 0x2222 != 0 => "A pair of jacks or better already pays, and it can still grow.".into(),
        (2, 1) | (3, 1) => "A low pair doesn't pay yet, but it beats chasing single high cards because it can become three of a kind.".into(),
        (3, 0) if royal => "Three cards to a royal flush can also make a flush, a straight or a high pair.".into(),
        (3, 0) if suited => "Three cards close together in one suit are your best chance here.".into(),
        (1, _) => "One high card gives you a chance to pair it, and nothing else here helps.".into(),
        _ => "High cards are worth keeping because a pair of jacks or better pays.".into(),
    }
}

fn article(kind: usize) -> String {
    let n = NAMES[kind].to_lowercase();
    match kind {
        0 | 1 | 2 | 3 | 7 => if kind == 1 { "a paying pair".into() } else { n },
        _ => format!("a {n}"),
    }
}

/// What a finished hand is and pays.
#[derive(Serialize)]
pub struct Finish {
    pub hand: &'static str,
    pub kind: usize,
    pub pays: i32,
}

pub fn finish(cards: &[u8], short: bool) -> Result<Finish, String> {
    if !valid(cards) {
        return Err("Those cards aren't a valid hand.".into());
    }
    let kind = cards.iter().fold(EMPTY, |p, c| p.with(*c)).kind();
    Ok(Finish { hand: NAMES[kind], kind, pays: pays(short)[kind] })
}

/// For every set of up to five cards, the total paid by all the hands that contain it.
/// With these sums, the best hold for a hand takes 243 lookups instead of millions of draws.
struct Sums {
    by_size: [Vec<i32>; 6],
}

const fn binomials() -> [[u32; 6]; 53] {
    let mut b = [[0; 6]; 53];
    let mut n = 0;
    while n < 53 {
        b[n][0] = 1;
        let mut k = 1;
        while k < 6 && n > 0 {
            b[n][k] = b[n - 1][k - 1] + b[n - 1][k];
            k += 1;
        }
        n += 1;
    }
    b
}
static CHOOSE: [[u32; 6]; 53] = binomials();

/// Position of every subset of a sorted hand in its table.
#[inline]
fn places(hand: &[u8; 5]) -> [u32; 32] {
    let mut at = [0u32; 32];
    for m in 1..32usize {
        // The highest card goes in last, so its place depends on how many are below it.
        let top = 31 - (m as u32).leading_zeros();
        at[m] = at[m & !(1 << top)] + CHOOSE[hand[top as usize] as usize][m.count_ones() as usize];
    }
    at
}

fn hands(mut f: impl FnMut([u8; 5], usize)) {
    for e in 4..52u8 { for d in 3..e { for c in 2..d { for b in 1..c { for a in 0..b {
        let h = [a, b, c, d, e];
        f(h, h.iter().fold(EMPTY, |p, c| p.with(*c)).kind());
    }}}}}
}

impl Sums {
    fn build(value: impl Fn(usize) -> i32) -> Sums {
        let mut by_size = [0, 1, 2, 3, 4, 5].map(|k| vec![0; CHOOSE[52][k] as usize]);
        hands(|h, kind| {
            let v = value(kind);
            if v != 0 {
                let at = places(&h);
                (0..32usize).for_each(|m| by_size[m.count_ones() as usize][at[m] as usize] += v);
            }
        });
        Sums { by_size }
    }
    /// Average over every draw that keeps `mask`: count the hands holding those cards, then take out the ones that reuse a discard.
    #[inline]
    fn average(&self, at: &[u32; 32], mask: usize) -> f64 {
        let gone = 31 & !mask;
        let (mut total, mut sub) = (0i64, gone);
        loop {
            let v = self.by_size[(mask | sub).count_ones() as usize][at[mask | sub] as usize] as i64;
            total += if sub.count_ones() % 2 == 0 { v } else { -v };
            if sub == 0 { break }
            sub = (sub - 1) & gone;
        }
        total as f64 / CHOOSE[47][gone.count_ones() as usize] as f64
    }
    fn best(&self, hand: &[u8; 5]) -> (usize, f64) {
        let at = places(hand);
        (0..32).map(|m| (m, self.average(&at, m))).max_by(|a, b| a.1.total_cmp(&b.1)).unwrap()
    }
}

fn sums(short: bool) -> &'static Sums {
    static BOTH: [OnceLock<Sums>; 2] = [OnceLock::new(), OnceLock::new()];
    BOTH[short as usize].get_or_init(|| Sums::build(|k| pays(short)[k]))
}

#[derive(Serialize)]
pub struct Quick {
    pub kind: usize,
    pub pays: i32,
}

/// The first `N` cards off a shuffled deck.
fn deal<const N: usize>(rng: &mut SmallRng) -> [u8; N] {
    let mut deck: [u8; 52] = std::array::from_fn(|i| i as u8);
    std::array::from_fn(|i| {
        let j = rng.random_range(i..52);
        deck.swap(i, j);
        deck[i]
    })
}

/// Plays many hands, always keeping the best cards.
pub fn run(seed: u64, count: u32, short: bool) -> Result<Vec<Quick>, String> {
    if !(1..=500).contains(&count) {
        return Err("Play between 1 and 500 hands at a time.".into());
    }
    let (mut rng, sums) = (SmallRng::seed_from_u64(seed), sums(short));
    Ok((0..count).map(|_| {
        let deal: [u8; 10] = deal(&mut rng);
        let mut hand: [u8; 5] = deal[..5].try_into().unwrap();
        hand.sort_unstable();
        let (mask, _) = sums.best(&hand);
        (0..5).filter(|i| mask >> i & 1 == 0).for_each(|i| hand[i] = deal[5 + i]);
        let kind = hand.iter().fold(EMPTY, |p, c| p.with(*c)).kind();
        Quick { kind, pays: pays(short)[kind] }
    }).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cards(text: &str) -> Vec<u8> {
        text.split(' ').map(|c| ("23456789TJQKA".find(&c[..1]).unwrap() + 13 * "cdhs".find(&c[1..]).unwrap()) as u8).collect()
    }
    fn kept(hand: &str) -> String {
        let a = advise(&cards(hand), false).unwrap();
        hand.split(' ').zip(a.holds[0].keep).filter(|x| x.1).map(|x| x.0).collect::<Vec<_>>().join(" ")
    }

    #[test]
    fn knows_every_hand() {
        let mut n = [0; 10];
        hands(|_, k| n[k] += 1);
        assert_eq!(n[1..], [337_920, 123_552, 54_912, 10_200, 5_108, 3_744, 624, 36, 4]);
    }

    #[test]
    fn keeps_the_right_cards() {
        for (hand, want) in [
            ("Kh Kd 7s 4c 2d", "Kh Kd"), ("4h 4d Ks Qc 2d", "4h 4d"), ("Th Jh Qh Kh 9c", "Th Jh Qh Kh"), // a royal draw beats the straight in hand
            ("Th Jh Qh Kh 2h", "Th Jh Qh Kh"), ("2h 6h 9h Jh Js", "Jh Js"), ("2h 6h 9h Jh 4s", "2h 6h 9h Jh"), ("4h 4d 6h 9h Jh", "6h 9h Jh"),
            ("2c 5d 7h 8s 3c", ""), ("5c 6d 7h 8s Kc", "5c 6d 7h 8s"), ("Jc Jd 4h 4s 9c", "Jc Jd 4h 4s"), ("9c Td Jh Qs Kc", "9c Td Jh Qs Kc"),
        ] {
            if hand.starts_with("4h 4d 6h") {
                assert_eq!(kept(hand), "4h 6h 9h Jh"); // four to a flush beats the low pair
            } else {
                assert_eq!(kept(hand), want, "{hand}");
            }
        }
        assert!(advise(&cards("2c 2c 7h 8s 3c"), false).is_err());
    }

    /// The quick sums and the full count of draws must agree on every choice.
    #[test]
    fn two_methods_agree() {
        let mut rng = SmallRng::seed_from_u64(5);
        for short in [false, true] {
            for _ in 0..12 {
                let mut hand: [u8; 5] = deal(&mut rng);
                hand.sort_unstable();
                let at = places(&hand);
                for h in advise(&hand, short).unwrap().holds {
                    let mask = (0..5).filter(|i| h.keep[*i]).map(|i| 1 << i).sum();
                    assert!((sums(short).average(&at, mask) - h.back).abs() < 1e-9);
                }
            }
        }
    }

    /// Perfect play over all 2,598,960 deals, against the published returns.
    #[test]
    fn perfect_play_returns() {
        for short in [false, true] {
            let s = sums(short);
            let each: Vec<Sums> = (0..10).map(|k| Sums::build(move |x| (x == k) as i32)).collect();
            let (mut back, mut by) = (0.0, [0.0; 10]);
            hands(|h, _| {
                let (mask, v) = s.best(&h);
                back += v;
                let at = places(&h);
                (0..10).for_each(|k| by[k] += each[k].average(&at, mask));
            });
            let n = CHOOSE[52][5] as f64;
            println!("{short} {:.6} {:?}", back / n, by.map(|b| b / n));
            assert!((back / n - if short { 0.972984 } else { 0.995439 }).abs() < 1e-6);
            (0..10).for_each(|k| assert!((by[k] / n / CHANCES[short as usize][k] - 1.0).abs() < 1e-4));
        }
    }
}
