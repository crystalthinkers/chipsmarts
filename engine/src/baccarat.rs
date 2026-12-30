//! Baccarat: exact odds for eight decks, and the fixed drawing rules.

use serde::Serialize;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Side {
    Player,
    Banker,
    Tie,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Bet {
    pub side: Side,
    pub win: f64,
    pub push: f64,
    pub house_edge: f64,
}

#[derive(Debug, Serialize)]
pub struct Round {
    /// How many cards each side ends with. Cards are dealt player, banker, player, banker, then any third cards.
    pub player: Vec<u8>,
    pub banker: Vec<u8>,
    pub totals: (u32, u32),
    pub winner: Side,
    pub why: String,
}

/// Points for a card from 0 to 51, where card % 13 is 0 for a two and 12 for an ace.
fn points(card: u8) -> u32 {
    match card % 13 {
        12 => 1,
        r if r >= 8 => 0,
        r => r as u32 + 2,
    }
}

fn banker_draws(banker: u32, third: Option<u32>) -> bool {
    match third {
        None => banker <= 5,
        Some(t) => match banker {
            0..=2 => true,
            3 => t != 8,
            4 => (2..=7).contains(&t),
            5 => (4..=7).contains(&t),
            6 => (6..=7).contains(&t),
            _ => false,
        },
    }
}

fn winner(p: u32, b: u32) -> Side {
    match p.cmp(&b) {
        std::cmp::Ordering::Greater => Side::Player,
        std::cmp::Ordering::Less => Side::Banker,
        std::cmp::Ordering::Equal => Side::Tie,
    }
}

/// Plays a round from the top of the shoe.
pub fn play(cards: &[u8]) -> Result<Round, String> {
    if cards.len() != 6 || cards.iter().any(|c| *c > 51) {
        return Err("A baccarat round needs six cards from the shoe.".into());
    }
    let (mut player, mut banker) = (vec![cards[0], cards[2]], vec![cards[1], cards[3]]);
    let sum = |h: &[u8]| h.iter().map(|&c| points(c)).sum::<u32>() % 10;
    let (p2, b2) = (sum(&player), sum(&banker));
    let mut why = String::new();
    if p2 >= 8 || b2 >= 8 {
        why += "An 8 or 9 on the first two cards ends the round at once.";
    } else {
        let mut next = 4;
        let third = (p2 <= 5).then(|| {
            next += 1;
            player.push(cards[4]);
            points(cards[4])
        });
        why += &if third.is_some() { format!("Player had {p2}, so it drew. ") } else { format!("Player had {p2}, so it stood. ") };
        if banker_draws(b2, third) {
            banker.push(cards[next]);
            why += &format!("Banker had {b2} and drew.");
        } else {
            why += &format!("Banker had {b2} and stood.");
        }
    }
    let totals = (sum(&player), sum(&banker));
    Ok(Round { winner: winner(totals.0, totals.1), player, banker, totals, why })
}

/// Chances of each result, counted over every way eight decks can be dealt.
pub fn odds() -> Vec<Bet> {
    // Cards left by points: 128 worth nothing and 32 of each other value.
    let mut left = [32.0f64; 10];
    left[0] = 128.0;
    let mut total = 416.0;
    let mut out = [0.0f64; 3];
    let draw = |left: &mut [f64; 10], total: &mut f64, v: usize| {
        let p = left[v] / *total;
        left[v] -= 1.0;
        *total -= 1.0;
        p
    };
    let undo = |left: &mut [f64; 10], total: &mut f64, v: usize| {
        left[v] += 1.0;
        *total += 1.0;
    };
    for a in 0..10 { for b in 0..10 { for c in 0..10 { for d in 0..10 {
        let mut p = 1.0;
        for v in [a, b, c, d] { p *= draw(&mut left, &mut total, v); }
        let (ps, bs) = (((a + c) % 10) as u32, ((b + d) % 10) as u32);
        if ps >= 8 || bs >= 8 {
            out[winner(ps, bs) as usize] += p;
        } else {
            let thirds: Vec<Option<usize>> = if ps <= 5 { (0..10).map(Some).collect() } else { vec![None] };
            for t in thirds {
                let q = t.map_or(1.0, |t| draw(&mut left, &mut total, t));
                let end = t.map_or(ps, |t| (ps + t as u32) % 10);
                if banker_draws(bs, t.map(|t| t as u32)) {
                    for e in 0..10 {
                        let r = left[e] / total;
                        out[winner(end, (bs + e as u32) % 10) as usize] += p * q * r;
                    }
                } else {
                    out[winner(end, bs) as usize] += p * q;
                }
                if let Some(t) = t { undo(&mut left, &mut total, t); }
            }
        }
        for v in [a, b, c, d] { undo(&mut left, &mut total, v); }
    }}}}
    let [player, banker, tie] = out;
    vec![
        // Banker wins pay 0.95 to 1, after the 5% commission.
        Bet { side: Side::Banker, win: banker, push: tie, house_edge: player - 0.95 * banker },
        Bet { side: Side::Player, win: player, push: tie, house_edge: banker - player },
        Bet { side: Side::Tie, win: tie, push: 0.0, house_edge: 1.0 - 9.0 * tie },
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn odds_match_the_published_figures() {
        let o = odds();
        for (bet, win, edge) in [(&o[0], 0.458597, 0.010579), (&o[1], 0.446247, 0.012351), (&o[2], 0.095156, 0.143596)] {
            assert!((bet.win - win).abs() < 1e-5 && (bet.house_edge - edge).abs() < 1e-5, "{bet:?}");
        }
    }

    #[test]
    fn follows_the_drawing_rules() {
        // A card with these points: 0 is a king, 1 an ace.
        let c = |v: u8| if v == 0 { 11 } else if v == 1 { 12 } else { v - 2 };
        let go = |p1, b1, p2, b2, x, y| play(&[c(p1), c(b1), c(p2), c(b2), c(x), c(y)]).unwrap();
        let natural = go(9, 2, 0, 3, 5, 5);
        assert_eq!((natural.player.len(), natural.banker.len(), natural.winner), (2, 2, Side::Player));
        // Player 6 stands, banker 5 draws the next card.
        let r = go(6, 5, 0, 0, 3, 9);
        assert_eq!((r.player.len(), r.banker.len(), r.totals, r.winner), (2, 3, (6, 8), Side::Banker));
        // Banker 3 stands only against a third card of 8.
        assert_eq!(go(5, 3, 0, 0, 8, 1).banker.len(), 2);
        assert_eq!(go(5, 3, 0, 0, 9, 1).banker.len(), 3);
        assert_eq!(go(5, 6, 0, 0, 6, 1).banker.len(), 3);
        assert_eq!(go(5, 6, 0, 0, 5, 1).banker.len(), 2);
        assert!(play(&[1, 2, 3]).is_err());
    }
}
