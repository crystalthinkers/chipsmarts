//! One entry point for the card games, shared by the browser and the server.

use crate::{baccarat, blackjack, holdem, slot, video};
use serde::{Deserialize, Serialize};

#[derive(Deserialize)]
#[serde(tag = "ask", rename_all = "lowercase", rename_all_fields = "camelCase")]
pub enum GameRequest {
    Blackjack { cards: Vec<u32>, up: u32, rules: blackjack::Rules, can_double: bool, can_split: bool },
    BlackjackChart { rules: blackjack::Rules },
    Holdem { hole: Vec<u8>, flop: Vec<u8> },
    HoldemShowdown { hole: Vec<u8>, board: Vec<u8>, dealer: Vec<u8> },
    Baccarat { cards: Vec<u8> },
    BaccaratOdds,
    VideoTable { short: bool },
    VideoAdvice { cards: Vec<u8>, short: bool },
    VideoFinish { cards: Vec<u8>, short: bool },
    VideoRun { seed: u64, count: u32, short: bool },
    SlotOdds,
    SlotSpin { seed: u64 },
    SlotRun { seed: u64, spins: u32 },
    SlotChase { seed: u64 },
}

#[derive(Serialize)]
#[serde(untagged)]
pub enum GameReply {
    Blackjack(blackjack::Advice),
    BlackjackChart(blackjack::Chart),
    Holdem(holdem::Advice),
    HoldemShowdown(holdem::Showdown),
    Baccarat(baccarat::Round),
    BaccaratOdds(Vec<baccarat::Bet>),
    VideoTable(video::Table),
    VideoAdvice(video::Advice),
    VideoFinish(video::Finish),
    VideoRun(Vec<video::Quick>),
    SlotOdds(slot::Odds),
    SlotSpin(slot::Spin),
    SlotRun(Vec<slot::Quick>),
    SlotChase(slot::Chase),
}

pub fn game(request: &GameRequest) -> Result<GameReply, String> {
    Ok(match request {
        GameRequest::Blackjack { cards, up, rules, can_double, can_split } => GameReply::Blackjack(blackjack::advise(cards, *up, *rules, *can_double, *can_split)?),
        GameRequest::BlackjackChart { rules } => GameReply::BlackjackChart(blackjack::chart(*rules)),
        GameRequest::Holdem { hole, flop } => GameReply::Holdem(holdem::advise(hole, flop)?),
        GameRequest::HoldemShowdown { hole, board, dealer } => GameReply::HoldemShowdown(holdem::showdown(hole, board, dealer)?),
        GameRequest::Baccarat { cards } => GameReply::Baccarat(baccarat::play(cards)?),
        GameRequest::BaccaratOdds => GameReply::BaccaratOdds(baccarat::odds()),
        GameRequest::VideoTable { short } => GameReply::VideoTable(video::table(*short)),
        GameRequest::VideoAdvice { cards, short } => GameReply::VideoAdvice(video::advise(cards, *short)?),
        GameRequest::VideoFinish { cards, short } => GameReply::VideoFinish(video::finish(cards, *short)?),
        GameRequest::VideoRun { seed, count, short } => GameReply::VideoRun(video::run(*seed, *count, *short)?),
        GameRequest::SlotOdds => GameReply::SlotOdds(slot::odds()),
        GameRequest::SlotSpin { seed } => GameReply::SlotSpin(slot::spin(*seed)),
        GameRequest::SlotRun { seed, spins } => GameReply::SlotRun(slot::run(*seed, *spins)?),
        GameRequest::SlotChase { seed } => GameReply::SlotChase(slot::chase(*seed)),
    })
}
