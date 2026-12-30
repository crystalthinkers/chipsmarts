//! Casino Hold'em: the player against the dealer, with exact odds after the flop.

use serde::Serialize;

/// Cards are 0 to 51: rank is card % 13 (0 is a two, 12 is an ace) and suit is card / 13.
type Card = u8;

/// The best five-card hand as a number: higher wins, equal ties. The top digit is the kind of hand.
pub fn score(cards: &[Card]) -> u32 {
    let (mut counts, mut suits) = ([0u8; 13], [0u16; 4]);
    for &c in cards {
        counts[(c % 13) as usize] += 1;
        suits[(c / 13) as usize] |= 1 << (c % 13);
    }
    let all = suits[0] | suits[1] | suits[2] | suits[3];
    // The top card of a straight, counting an ace as low for the five-high one.
    let straight = |m: u16| (4..13).rev().find(|&h| (m >> (h - 4)) & 31 == 31).or(if m & 0b1_0000_0000_1111 == 0b1_0000_0000_1111 { Some(3) } else { None });
    let pack = |kind: u32, ranks: &[u32]| (0..5).fold(kind, |n, i| n * 16 + ranks.get(i).copied().unwrap_or(0));
    let flush = suits.iter().find(|m| m.count_ones() >= 5);
    if let Some(high) = flush.and_then(|&m| straight(m)) {
        return pack(8, &[high]);
    }
    let (mut quad, mut trips, mut trips2, mut pairs) = (None, None, None, [None; 2]);
    for r in (0..13u32).rev() {
        match counts[r as usize] {
            4 => quad = Some(r),
            3 if trips.is_none() => trips = Some(r),
            3 => trips2 = Some(r),
            2 if pairs[0].is_none() => pairs[0] = Some(r),
            2 if pairs[1].is_none() => pairs[1] = Some(r),
            _ => {}
        }
    }
    let kickers = |skip: &[u32], n: usize| {
        let mut out = [0u32; 5];
        let mut i = 0;
        for r in (0..13u32).rev() {
            if i < n && counts[r as usize] > 0 && !skip.contains(&r) {
                out[i] = r;
                i += 1;
            }
        }
        out
    };
    if let Some(q) = quad {
        return pack(7, &[q, kickers(&[q], 1)[0]]);
    }
    if let (Some(t), Some(p)) = (trips, trips2.max(pairs[0])) {
        return pack(6, &[t, p]);
    }
    if let Some(&m) = flush {
        let mut top = [0u32; 5];
        (0..13u32).rev().filter(|r| m >> r & 1 == 1).take(5).enumerate().for_each(|(i, r)| top[i] = r);
        return pack(5, &top);
    }
    if let Some(high) = straight(all) {
        return pack(4, &[high]);
    }
    if let Some(t) = trips {
        let k = kickers(&[t], 2);
        return pack(3, &[t, k[0], k[1]]);
    }
    if let [Some(a), Some(b)] = pairs {
        return pack(2, &[a, b, kickers(&[a, b], 1)[0]]);
    }
    if let Some(p) = pairs[0] {
        let k = kickers(&[p], 3);
        return pack(1, &[p, k[0], k[1], k[2]]);
    }
    pack(0, &kickers(&[], 5))
}

const KIND: u32 = 16u32.pow(5);
/// A pair of fours, the least the dealer needs to play.
const QUALIFIES: u32 = KIND + 2 * 16u32.pow(4);

fn name(score: u32) -> String {
    const ONE: [&str; 13] = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "jack", "queen", "king", "ace"];
    let rank = |i: u32| ((score / 16u32.pow(4 - i)) % 16) as usize;
    let many = |r: usize| if r == 4 { "6s".to_string() } else { format!("{}s", ONE[r]) };
    match score / KIND {
        8 if rank(0) == 12 => "Royal flush".into(),
        8 => format!("Straight flush, {} high", ONE[rank(0)]),
        7 => format!("Four {}", many(rank(0))),
        6 => format!("Full house, {} over {}", many(rank(0)), many(rank(1))),
        5 => format!("Flush, {} high", ONE[rank(0)]),
        4 => format!("Straight, {} high", ONE[rank(0)]),
        3 => format!("Three {}", many(rank(0))),
        2 => format!("Two pair, {} and {}", many(rank(0)), many(rank(1))),
        1 => format!("Pair of {}", many(rank(0))),
        _ => format!("{} high", { let n = ONE[rank(0)]; n[..1].to_uppercase() + &n[1..] }),
    }
}

/// What the ante pays when the player wins.
fn ante_pays(score: u32) -> f64 {
    match score / KIND {
        8 if score % KIND / 16u32.pow(4) == 12 => 100.0,
        8 => 20.0,
        7 => 10.0,
        6 => 3.0,
        5 => 2.0,
        _ => 1.0,
    }
}

/// Result of calling, in antes. The call bet is two antes.
fn call_result(player: u32, dealer: u32) -> f64 {
    if dealer < QUALIFIES {
        // The dealer doesn't play: the ante wins and the call comes back.
        ante_pays(player)
    } else if player > dealer {
        ante_pays(player) + 2.0
    } else if player == dealer {
        0.0
    } else {
        -3.0
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Advice {
    pub hand: String,
    pub win: f64,
    pub tie: f64,
    /// Average result of calling, in antes. Folding always costs 1.
    pub call_ev: f64,
    pub dealer_plays: f64,
    pub call: bool,
    pub why: String,
}

#[derive(Debug, Serialize)]
pub struct Showdown {
    pub player: String,
    pub dealer: String,
    pub plays: bool,
    /// Result in antes.
    pub net: f64,
    pub why: String,
}

fn valid(cards: &[Card], n: usize) -> bool {
    cards.len() == n && cards.iter().all(|c| *c < 52) && cards.iter().enumerate().all(|(i, c)| !cards[..i].contains(c))
}

/// Exact odds of calling after the flop, over every turn, river and dealer hand.
pub fn advise(hole: &[Card], flop: &[Card]) -> Result<Advice, String> {
    let seen: Vec<Card> = hole.iter().chain(flop).copied().collect();
    if hole.len() != 2 || !valid(&seen, 5) {
        return Err("Those cards aren't a valid Hold'em hand.".into());
    }
    let deck: Vec<Card> = (0..52).filter(|c| !seen.contains(c)).collect();
    let (mut n, mut win, mut tie, mut plays, mut ev) = (0u64, 0u64, 0u64, 0u64, 0.0);
    let (mut mine, mut theirs) = ([0; 7], [0; 7]);
    mine[..5].copy_from_slice(&seen);
    theirs[..3].copy_from_slice(flop);
    for i in 0..deck.len() {
        for j in i + 1..deck.len() {
            (mine[5], mine[6], theirs[3], theirs[4]) = (deck[i], deck[j], deck[i], deck[j]);
            let player = score(&mine);
            for a in (0..deck.len()).filter(|a| *a != i && *a != j) {
                for b in (a + 1..deck.len()).filter(|b| *b != i && *b != j) {
                    (theirs[5], theirs[6]) = (deck[a], deck[b]);
                    let dealer = score(&theirs);
                    n += 1;
                    win += (player > dealer) as u64;
                    tie += (player == dealer) as u64;
                    plays += (dealer >= QUALIFIES) as u64;
                    ev += call_result(player, dealer);
                }
            }
        }
    }
    let part = |x: u64| x as f64 / n as f64;
    let (win, tie, call_ev) = (part(win), part(tie), ev / n as f64);
    let call = call_ev > -1.0;
    let share = format!("{:.0}%", win * 100.0);
    let why = if !call {
        format!("You'd win only {share} of the time. Calling costs more than the ante you give up.")
    } else if call_ev >= 0.0 {
        format!("You win {share} of the time, so calling makes money on average.")
    } else {
        format!("You win {share} of the time. Calling loses a little on average, but less than giving up the whole ante.")
    };
    Ok(Advice { hand: name(score(&seen)), win, tie, call_ev, dealer_plays: part(plays), call, why })
}

pub fn showdown(hole: &[Card], board: &[Card], dealer: &[Card]) -> Result<Showdown, String> {
    let all: Vec<Card> = hole.iter().chain(board).chain(dealer).copied().collect();
    if hole.len() != 2 || board.len() != 5 || !valid(&all, 9) {
        return Err("Those cards aren't a valid showdown.".into());
    }
    let (p, d) = (score(&all[..7]), score(&all[2..]));
    let (net, plays) = (call_result(p, d), d >= QUALIFIES);
    let why = if !plays {
        "The dealer needs a pair of 4s or better to play. Your ante wins and your call comes back."
    } else if net > 0.0 {
        "You have the better hand, so both bets win."
    } else if net == 0.0 {
        "The hands are equal, so your bets come back."
    } else {
        "The dealer has the better hand."
    };
    Ok(Showdown { player: name(p), dealer: name(d), plays, net, why: why.into() })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Reads cards such as "As Td 2c".
    fn cards(text: &str) -> Vec<Card> {
        text.split(' ').map(|c| {
            let (r, s) = c.split_at(1);
            ("23456789TJQKA".find(r).unwrap() + 13 * "cdhs".find(s).unwrap()) as Card
        }).collect()
    }

    #[test]
    fn hands_rank_in_order() {
        let ladder = [
            ("2c 4d 6h 8s Tc Qd Ah", "Ace high"), ("2c 2d 6h 8s Tc Qd Ah", "Pair of 2s"), ("4c 4d 6h 8s Tc Qd Kh", "Pair of 4s"),
            ("2c 2d 6h 6s Tc Qd Ah", "Two pair, 6s and 2s"), ("2c 2d 2h 8s Tc Qd Ah", "Three 2s"), ("Ac 2d 3h 4s 5c Kd Kh", "Straight, 5 high"),
            ("2c 3d 4h 5s 6c Kd Kh", "Straight, 6 high"), ("2c 4c 6c 8c Tc Qd Ah", "Flush, 10 high"), ("2c 2d 2h 3s 3c Qd Ah", "Full house, 2s over 3s"),
            ("3c 3d 3h 2s 2c 2d Ah", "Full house, 3s over 2s"), ("2c 2d 2h 2s Tc Qd Ah", "Four 2s"), ("Ac 2c 3c 4c 5c Kd Kh", "Straight flush, 5 high"), ("Tc Jc Qc Kc Ac 2d 2h", "Royal flush"),
        ];
        let mut last = 0;
        for (hand, want) in ladder {
            let s = score(&cards(hand));
            assert_eq!(name(s), want);
            assert!(s > last, "{want}");
            last = s;
        }
        // Three pairs: the best two count, and the kicker comes from what's left.
        assert_eq!(score(&cards("Ac Ad Kh Ks Qc Qd 2h")), score(&cards("Ac Ad Kh Ks Qc 3d 2h")));
    }

    /// Every five-card hand, counted against the known totals.
    #[test]
    fn five_card_totals_are_right() {
        let mut kinds = [0u32; 9];
        for a in 0..52u8 { for b in a + 1..52 { for c in b + 1..52 { for d in c + 1..52 { for e in d + 1..52 {
            kinds[(score(&[a, b, c, d, e]) / KIND) as usize] += 1;
        }}}}}
        assert_eq!(kinds, [1_302_540, 1_098_240, 123_552, 54_912, 10_200, 5_108, 3_744, 624, 40]);
    }

    #[test]
    fn dealer_needs_a_pair_of_fours() {
        let r = |d: &str, b: &str| showdown(&cards("As Kd"), &cards(b), &cards(d)).unwrap();
        let a = r("3c 3d", "2h 7s 9c Jd Qh");
        assert!(!a.plays && a.net == 1.0);
        let b = r("4c 4d", "2h 7s 9c Jd Qh");
        assert!(b.plays && b.net == -3.0);
        assert_eq!(r("4c 5d", "Ah 7s 9c 4h Qh").net, 3.0);
        assert_eq!(r("Ac Kh", "2h 7s 9c Jd Ah").net, 0.0);
    }

    #[test]
    fn knows_when_to_call() {
        let set = advise(&cards("As Ad"), &cards("Ah 7c 2d")).unwrap();
        assert!(set.call && set.win > 0.95 && set.call_ev > 2.0, "{set:?}");
        let junk = advise(&cards("3c 2d"), &cards("Kh Qs 8h")).unwrap();
        assert!(!junk.call, "{junk:?}");
        assert!(advise(&cards("As As"), &cards("Ah 7c 2d")).is_err());
    }
}
