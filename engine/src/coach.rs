//! Tells a player what a strategy bets next, and why, given the spins so far.

use super::*;

#[derive(Serialize)]
pub struct Bet {
    pub cover: String,
    pub amount: f64,
}

#[derive(Serialize)]
pub struct Advice {
    /// Number of the spin this advice is for, starting at 1.
    pub spin: usize,
    pub bets: Vec<Bet>,
    pub why: String,
    pub bankroll: f64,
    /// Set when the strategy says to stop, with the reason.
    pub done: Option<String>,
}

fn times(by: f64) -> String {
    if by == 100.0 {
        "double your bet".into()
    } else {
        format!("{} your bet by {}%", if by < 0.0 { "cut" } else { "raise" }, by.abs())
    }
}

fn reason(rule: &Progression, last: Option<bool>, streak: u32, now: &Progress, opening: f64) -> String {
    let result = |won: bool| if won { "You won" } else { "You lost" };
    match (rule, last) {
        (Progression::Labouchere { .. }, _) => {
            let shown: Vec<String> = now.line.iter().map(|n| format!("${}", (n * opening).round())).collect();
            let start = last.map_or(String::new(), |won| format!("{}, so {}. ", result(won), if won { "cross off both ends" } else { "add that bet to the end" }));
            format!("{start}Your line is {}. Bet the two ends added together.", shown.join(", "))
        }
        (_, None) => "Start with your opening bet.".into(),
        (Progression::Fibonacci, Some(won)) => format!("{}, so move {} along 1, 1, 2, 3, 5, 8.", result(won), if won { "back two steps" } else { "one step" }),
        (Progression::Sequence { steps }, Some(won)) => {
            let shown = steps.iter().map(f64::to_string).collect::<Vec<_>>().join(", ");
            match (won, now.at) {
                (true, 0) => format!("You won the last step of {shown}, so start again."),
                (true, at) => format!("You won, so move to step {} of {shown}.", at + 1),
                _ => format!("You lost, so go back to the start of {shown}."),
            }
        }
        (Progression::Grind, Some(false)) => "You lost, so keep the same bet.".into(),
        (Progression::Grind, Some(true)) if now.wins == 1 => "This round finished one opening bet ahead, so start a new one.".into(),
        (Progression::Grind, Some(true)) if (now.units - (1.0 - now.up)).abs() < 1e-9 => "You won. This is all it takes to finish the round one opening bet ahead.".into(),
        (Progression::Grind, Some(true)) => "You won, so raise your bet by one opening bet.".into(),
        (Progression::Rules { on_loss, on_win, reset_after_wins, reset_after_losses }, Some(won)) => {
            let limit = if won { *reset_after_wins } else { *reset_after_losses };
            if limit > 0 && streak == limit {
                return format!("That's {limit} {} in a row, so go back to your opening bet.", if won { "wins" } else { "losses" });
            }
            if matches!((on_loss, on_win), (Step::Same, Step::Same)) {
                return "Win or lose, keep the same bet.".into();
            }
            let step = match if won { on_win } else { on_loss } {
                Step::Same => "keep the same bet".into(),
                Step::Reset => "go back to your opening bet".into(),
                Step::Percent { by } => times(*by),
                Step::Units { by } => format!("{} your bet by {} opening {}", if *by < 0.0 { "lower" } else { "raise" }, by.abs(), if by.abs() == 1.0 { "bet" } else { "bets" }),
            };
            format!("{}, so {step}.", result(won))
        }
    }
}

/// Replays the spins as if every piece of advice had been followed, in whole dollars.
pub fn coach(s: &Strategy, o: &Settings, pockets: &[usize]) -> Result<Advice, String> {
    check(s, o)?;
    if pockets.len() > 1000 || pockets.iter().any(|&p| p >= o.wheel.pockets()) {
        return Err("Those spins aren't valid for this wheel.".into());
    }
    let mut progress = Progress::new(&s.progression);
    let mut bankroll = o.bankroll;
    let (mut last, mut streak, mut level) = (None, 0, false);
    for turn in 0..=pockets.len() {
        let base = match s.stake {
            Stake::Fixed => o.opening_bet.round().max(1.0),
            Stake::Percent { pct } => (bankroll * pct / 100.0).round().max(1.0),
        };
        let wanted = (progress.stake() * base).round().max(1.0);
        let stake = wanted.min(o.table_limit.floor());
        let bets: Vec<Bet> = s.legs.iter().map(|l| Bet { cover: l.cover.clone(), amount: (stake * l.share / 100.0).round().max(1.0) }).collect();
        let total: f64 = bets.iter().map(|b| b.amount).sum();
        if turn == pockets.len() {
            let up = bankroll - o.bankroll;
            let done = if s.stop_win_pct > 0.0 && up >= o.bankroll * s.stop_win_pct / 100.0 {
                Some(format!("You're up {}% or more, so this strategy says to leave.", s.stop_win_pct))
            } else if s.stop_loss_pct > 0.0 && -up >= o.bankroll * s.stop_loss_pct / 100.0 {
                Some(format!("You're down {}% or more, so this strategy says to leave.", s.stop_loss_pct))
            } else if total > bankroll {
                Some(format!("The next bet is ${total}, but you only have ${}. This is where the strategy breaks.", bankroll.floor()))
            } else {
                None
            };
            let mut why = if level { "You broke even, so repeat the bet.".into() } else { reason(&s.progression, last, streak, &progress, base) };
            if wanted > stake {
                why += &format!(" It should be ${wanted}, but the table limit stops you at ${stake}.");
            }
            return Ok(Advice { spin: turn + 1, bets, why, bankroll, done });
        }
        let net: f64 = bets.iter().map(|b| b.amount * (leg_return(&b.cover, pockets[turn], o.wheel) - 1.0)).sum();
        bankroll += net;
        level = net.abs() < 1e-9;
        if !level {
            let won = net > 0.0;
            streak = if last == Some(won) { streak + 1 } else { 1 };
            // A streak that has just triggered a reset starts counting again.
            if let Progression::Rules { reset_after_wins, reset_after_losses, .. } = &s.progression {
                let limit = if won { *reset_after_wins } else { *reset_after_losses };
                if limit > 0 && streak > limit {
                    streak = 1;
                }
            }
            last = Some(won);
            progress.advance(net / base, stake / base);
        }
    }
    unreachable!("the loop returns on its last turn")
}

#[derive(Serialize)]
pub struct Turn {
    pub stake: f64,
    pub net: f64,
}

#[derive(Serialize)]
pub struct Run {
    /// One entry for each spin played. Shorter than asked for when the strategy stops early.
    pub turns: Vec<Turn>,
    pub done: Option<String>,
}

/// Plays on from the spins so far, following the advice each time.
pub fn play_on(s: &Strategy, o: &Settings, pockets: &[usize], from: usize) -> Result<Run, String> {
    if from > pockets.len() || pockets.len() - from > 500 {
        return Err("Play between 1 and 500 spins at a time.".into());
    }
    let mut turns = vec![];
    let mut now = coach(s, o, &pockets[..from])?;
    for end in from + 1..=pockets.len() {
        if now.done.is_some() {
            break;
        }
        let next = coach(s, o, &pockets[..end])?;
        turns.push(Turn { stake: now.bets.iter().map(|b| b.amount).sum(), net: next.bankroll - now.bankroll });
        now = next;
    }
    Ok(Run { turns, done: now.done })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn get(key: &str) -> Strategy {
        builtins().into_iter().find(|b| b.key == key).unwrap().strategy
    }
    /// 1 is red, 2 is black.
    fn next(key: &str, pockets: &[usize]) -> Advice {
        coach(&get(key), &Settings::default(), pockets).unwrap()
    }

    #[test]
    fn follows_each_system() {
        for (key, want) in [("martingale", [10., 20., 40., 10.]), ("dalembert", [10., 20., 30., 20.]), ("fibonacci", [10., 10., 20., 10.]), ("labouchere", [10., 12., 14., 14.]), ("flat", [10., 10., 10., 10.]), ("steps", [10., 10., 10., 30.]), ("oscar", [10., 10., 10., 20.])] {
            for (i, w) in want.iter().enumerate() {
                let a = next(key, &[2, 2, 1][..i]);
                assert_eq!((a.spin, a.bets[0].amount), (i + 1, *w), "{key}");
            }
        }
        assert_eq!(next("martingale", &[2]).why, "You lost, so double your bet.");
        assert_eq!(next("martingale", &[2, 2, 1]).bankroll, 1010.0);
    }

    #[test]
    fn plays_many_spins_in_one_go() {
        let o = Settings::default();
        let run = play_on(&get("martingale"), &o, &[2, 2, 1, 2], 1).unwrap();
        assert_eq!(run.turns.iter().map(|t| (t.stake, t.net)).collect::<Vec<_>>(), [(20., -20.), (40., 40.), (10., -10.)]);
        // Seven losses in a row stop it early.
        let run = play_on(&get("martingale"), &o, &[2; 40], 0).unwrap();
        assert!(run.turns.len() < 40 && run.done.is_some());
        assert!(play_on(&get("flat"), &o, &[1; 501], 0).is_err());
    }

    #[test]
    fn paroli_resets_after_three_wins() {
        let amounts: Vec<f64> = (0..5).map(|i| next("paroli", &[1; 4][..i]).bets[0].amount).collect();
        assert_eq!(amounts, [10., 20., 40., 10., 20.]);
        assert!(next("paroli", &[1; 3]).why.contains("3 wins in a row"));
        assert!(next("paroli", &[1; 4]).why.contains("double"));
    }

    #[test]
    fn explains_steps_and_rounds() {
        assert!(next("steps", &[1]).why.contains("step 2 of 1, 3, 2, 6"));
        assert!(next("steps", &[1; 4]).why.contains("start again"));
        assert!(next("oscar", &[2, 2, 2, 1]).why.contains("raise"));
        assert!(next("oscar", &[2, 2, 1, 1]).why.contains("start a new one"));
        assert!(next("oscar", &[2, 1]).why.contains("all it takes"));
    }

    #[test]
    fn explains_the_table_limit_and_running_out() {
        assert!(next("martingale", &[2; 6]).why.contains("table limit"));
        let a = next("martingale", &[2; 7]);
        assert!(a.done.unwrap().contains("breaks"));
    }

    #[test]
    fn splits_a_bet_into_whole_dollars() {
        let o = Settings { opening_bet: 20.0, ..Settings::default() };
        let a = coach(&get("bond"), &o, &[0]).unwrap();
        assert_eq!(a.bets.iter().map(|b| b.amount).collect::<Vec<_>>(), [14., 5., 1.]);
        assert_eq!(a.bankroll, 1016.0);
        assert!(coach(&get("flat"), &o, &[37]).is_err());
    }
}
