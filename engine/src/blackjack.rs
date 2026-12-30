//! Blackjack odds, worked out exactly for a shoe large enough that cards seen don't change it.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Rules {
    pub dealer_hits_soft_17: bool,
    /// Blackjack pays 6 to 5 instead of 3 to 2.
    pub six_to_five: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Move {
    Hit,
    Stand,
    Double,
    Split,
}

#[derive(Clone, Copy, Debug, Default)]
struct Odds {
    win: f64,
    push: f64,
    /// Average result in opening bets.
    ev: f64,
}

#[derive(Clone, Debug, Serialize)]
pub struct Choice {
    #[serde(rename = "move")]
    pub action: Move,
    pub ev: f64,
    pub win: f64,
    pub push: f64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Advice {
    pub total: u32,
    pub soft: bool,
    /// Best first.
    pub choices: Vec<Choice>,
    pub why: String,
    pub dealer_bust: f64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Chart {
    /// Rows of a hand's name and the best move against 2 to 10, then an ace.
    pub hard: Vec<(String, Vec<Move>)>,
    pub soft: Vec<(String, Vec<Move>)>,
    pub pairs: Vec<(String, Vec<Move>)>,
    pub house_edge: f64,
}

type Hand = (u32, bool);

/// 1 is an ace, 10 is any ten or face card.
fn chance(card: u32) -> f64 {
    if card == 10 { 4.0 / 13.0 } else { 1.0 / 13.0 }
}

fn add((total, soft): Hand, card: u32) -> Hand {
    let (mut t, mut s) = if card == 1 && total + 11 <= 21 { (total + 11, true) } else { (total + card, soft) };
    if t > 21 && s {
        t -= 10;
        s = false;
    }
    (t, s)
}

fn count(cards: &[u32]) -> Hand {
    cards.iter().fold((0, false), |h, &c| add(h, c))
}

/// Chances that the dealer finishes on 17, 18, 19, 20, 21 or busts, once a blackjack has been ruled out.
fn dealer(up: u32, rules: Rules) -> [f64; 6] {
    fn draw(hand: Hand, p: f64, rules: Rules, out: &mut [f64; 6]) {
        let (t, soft) = hand;
        if t > 21 {
            out[5] += p;
        } else if t > 17 || (t == 17 && !(soft && rules.dealer_hits_soft_17)) {
            out[(t - 17) as usize] += p;
        } else {
            (1..=10).for_each(|c| draw(add(hand, c), p * chance(c), rules, out));
        }
    }
    let banned = match up {
        1 => 10,
        10 => 1,
        _ => 0,
    };
    let left = if banned > 0 { 1.0 - chance(banned) } else { 1.0 };
    let mut out = [0.0; 6];
    for c in (1..=10).filter(|&c| c != banned) {
        draw(add(add((0, false), up), c), chance(c) / left, rules, &mut out);
    }
    out
}

struct Table {
    dealer: [f64; 6],
    hits: HashMap<Hand, Odds>,
}

impl Table {
    fn new(up: u32, rules: Rules) -> Self {
        Table { dealer: dealer(up, rules), hits: HashMap::new() }
    }

    fn stand(&self, total: u32) -> Odds {
        if total > 21 {
            return Odds { win: 0.0, push: 0.0, ev: -1.0 };
        }
        let mut o = Odds { win: self.dealer[5], ..Odds::default() };
        for (i, p) in self.dealer[..5].iter().enumerate() {
            match total.cmp(&(17 + i as u32)) {
                std::cmp::Ordering::Greater => o.win += p,
                std::cmp::Ordering::Equal => o.push = *p,
                std::cmp::Ordering::Less => {}
            }
        }
        o.ev = 2.0 * o.win + o.push - 1.0;
        o
    }

    /// Average over the next card, playing on as given.
    fn next(&mut self, hand: Hand, mut then: impl FnMut(&mut Self, Hand) -> Odds) -> Odds {
        (1..=10).fold(Odds::default(), |sum, c| {
            let (p, o) = (chance(c), then(self, add(hand, c)));
            Odds { win: sum.win + p * o.win, push: sum.push + p * o.push, ev: sum.ev + p * o.ev }
        })
    }

    fn hit(&mut self, hand: Hand) -> Odds {
        if let Some(o) = self.hits.get(&hand) {
            return *o;
        }
        let o = self.next(hand, |t, h| {
            let stand = t.stand(h.0);
            if h.0 >= 21 {
                return stand;
            }
            let hit = t.hit(h);
            if hit.ev > stand.ev { hit } else { stand }
        });
        self.hits.insert(hand, o);
        o
    }

    fn double(&mut self, hand: Hand) -> Odds {
        let o = self.next(hand, |t, h| t.stand(h.0));
        Odds { ev: o.ev * 2.0, ..o }
    }

    /// Two hands, doubling allowed, no second split. Split aces take one card each.
    fn split(&mut self, card: u32) -> Odds {
        let o = self.next(add((0, false), card), |t, h| {
            let stand = t.stand(h.0);
            if card == 1 || h.0 == 21 {
                return stand;
            }
            [stand, t.hit(h), t.double(h)].into_iter().max_by(|a, b| a.ev.total_cmp(&b.ev)).unwrap()
        });
        Odds { ev: o.ev * 2.0, ..o }
    }

    fn choices(&mut self, cards: &[u32], can_double: bool, can_split: bool) -> Vec<Choice> {
        let hand = count(cards);
        let mut all = vec![(Move::Stand, self.stand(hand.0)), (Move::Hit, self.hit(hand))];
        if can_double && cards.len() == 2 {
            all.push((Move::Double, self.double(hand)));
        }
        if can_split && cards.len() == 2 && cards[0] == cards[1] {
            all.push((Move::Split, self.split(cards[0])));
        }
        all.sort_by(|a, b| b.1.ev.total_cmp(&a.1.ev));
        all.into_iter().map(|(action, o)| Choice { action, ev: o.ev, win: o.win, push: o.push }).collect()
    }
}

fn card_name(c: u32) -> String {
    if c == 1 { "ace".into() } else { c.to_string() }
}

fn explain(best: Move, cards: &[u32], hand: Hand, up: u32, bust: f64) -> String {
    let (total, soft) = hand;
    let (dealer, bust) = (card_name(up), format!("{:.0}%", bust * 100.0));
    match best {
        Move::Split if cards[0] == 1 => "Two aces make a poor 12, but each one is a strong start on its own.".into(),
        Move::Split if cards[0] == 8 => "16 is the worst hand in the game. Two hands that start with 8 do better.".into(),
        Move::Split => format!("Two hands that start with {} do better than one {total} against the dealer's {dealer}.", card_name(cards[0])),
        Move::Double if soft => format!("One card can't bust you, and the dealer's {dealer} goes bust {bust} of the time. Put more money out."),
        Move::Double => format!("{total} is a great start, and one more card often makes a winning hand. Put more money out."),
        Move::Stand if total >= 17 && !soft => format!("Another card would probably bust {total}."),
        Move::Stand if soft => format!("Your {total} is already good. Another card is more likely to hurt it."),
        Move::Stand => format!("The dealer's {dealer} is weak and goes bust {bust} of the time. Let them take the risk."),
        Move::Hit if soft => "Your ace can count as 1, so one more card can't bust you.".into(),
        Move::Hit if total <= 11 => "No single card can bust you.".into(),
        Move::Hit if (2..=6).contains(&up) => format!("The dealer's {dealer} isn't quite weak enough to rely on, and few cards bust {total}."),
        Move::Hit => format!("The dealer's {dealer} is strong and goes bust only {bust} of the time. Standing on {total} usually loses."),
    }
}

/// Cards are 1 to 13, with 1 for an ace and 11 to 13 for the face cards.
pub fn advise(cards: &[u32], up: u32, rules: Rules, can_double: bool, can_split: bool) -> Result<Advice, String> {
    if cards.len() < 2 || cards.len() > 21 || !cards.iter().chain([&up]).all(|c| (1..=13).contains(c)) {
        return Err("Those cards aren't a valid blackjack hand.".into());
    }
    let cards: Vec<u32> = cards.iter().map(|&c| c.min(10)).collect();
    let (up, hand) = (up.min(10), count(&cards));
    if hand.0 > 21 {
        return Err("That hand has already gone bust.".into());
    }
    let mut table = Table::new(up, rules);
    let choices = table.choices(&cards, can_double, can_split);
    let bust = table.dealer[5];
    Ok(Advice { total: hand.0, soft: hand.1, why: explain(choices[0].action, &cards, hand, up, bust), choices, dealer_bust: bust })
}

/// The best move for every starting hand, and the house edge when they're all followed.
pub fn chart(rules: Rules) -> Chart {
    let mut tables: Vec<Table> = (2..=10).chain([1]).map(|up| Table::new(up, rules)).collect();
    let mut row = |name: String, cards: [u32; 2]| (name, tables.iter_mut().map(|t| t.choices(&cards, true, true)[0].action).collect::<Vec<_>>());
    let hard = (5..=17).map(|t| row(t.to_string(), if t <= 11 { [2, t - 2] } else { [10, t - 10] })).filter(|(n, _)| n != "4").collect();
    let soft = (2..=9).map(|c| row(format!("A, {c}"), [1, c])).collect();
    let pairs = (2..=10).chain([1]).map(|c| row(if c == 1 { "A, A".into() } else { format!("{c}, {c}") }, [c, c])).collect();

    let pays = if rules.six_to_five { 1.2 } else { 1.5 };
    let mut ev = 0.0;
    for (i, up) in (2..=10).chain([1]).enumerate() {
        let dealer_natural = match up {
            1 => chance(10),
            10 => chance(1),
            _ => 0.0,
        };
        for a in 1..=10 {
            for b in 1..=10 {
                let result = if a + b == 11 && (a == 1 || b == 1) {
                    (1.0 - dealer_natural) * pays
                } else {
                    (1.0 - dealer_natural) * tables[i].choices(&[a, b], true, true)[0].ev - dealer_natural
                };
                ev += chance(up) * chance(a) * chance(b) * result;
            }
        }
    }
    Chart { hard, soft, pairs, house_edge: -ev }
}

#[cfg(test)]
mod tests {
    use super::*;
    const RULES: Rules = Rules { dealer_hits_soft_17: false, six_to_five: false };

    fn best(cards: &[u32], up: u32) -> Move {
        advise(cards, up, RULES, true, true).unwrap().choices[0].action
    }

    #[test]
    fn matches_basic_strategy() {
        use Move::*;
        for (cards, up, want) in [
            ([10, 6], 10, Hit), ([10, 6], 6, Stand), ([10, 2], 3, Hit), ([10, 2], 4, Stand), ([10, 7], 1, Stand),
            ([6, 5], 6, Double), ([6, 4], 10, Hit), ([5, 4], 3, Double), ([5, 4], 7, Hit), ([5, 5], 9, Double),
            ([1, 7], 3, Double), ([1, 7], 8, Stand), ([1, 7], 9, Hit), ([1, 6], 2, Hit), ([1, 6], 4, Double), ([1, 8], 6, Stand),
            ([8, 8], 10, Split), ([1, 1], 1, Split), ([13, 12], 6, Stand), ([9, 9], 7, Stand), ([9, 9], 9, Split), ([4, 4], 5, Split), ([4, 4], 4, Hit),
        ] {
            assert_eq!(best(&cards, up), want, "{cards:?} against {up}");
        }
    }

    #[test]
    fn dealer_odds_match_published_tables() {
        for up in 1..=10 {
            assert!((dealer(up, RULES).iter().sum::<f64>() - 1.0).abs() < 1e-12);
        }
        // Infinite deck, dealer stands on soft 17.
        assert!((dealer(6, RULES)[5] - 0.4232).abs() < 0.0005, "{}", dealer(6, RULES)[5]);
        assert!((dealer(5, RULES)[5] - 0.4164).abs() < 0.0005);
    }

    #[test]
    fn house_edge_is_about_half_a_percent() {
        let edge = |h, s| chart(Rules { dealer_hits_soft_17: h, six_to_five: s }).house_edge;
        let base = edge(false, false);
        assert!((0.004..0.008).contains(&base), "{base}");
        // Hitting soft 17 costs about 0.2%, and 6 to 5 costs about 1.4%.
        assert!((0.0015..0.0030).contains(&(edge(true, false) - base)));
        assert!((0.0125..0.0145).contains(&(edge(false, true) - base)));
    }

    #[test]
    fn bad_hands_are_refused() {
        assert!(advise(&[10], 5, RULES, true, true).is_err());
        assert!(advise(&[10, 14], 5, RULES, true, true).is_err());
        assert!(advise(&[10, 9, 8], 5, RULES, true, true).is_err());
        assert_eq!(advise(&[10, 2, 3], 5, RULES, true, true).unwrap().choices.len(), 2);
    }
}
