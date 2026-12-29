//! Simulation, saved strategies and the public library.

use crate::{
    auth::{self, User},
    now,
    sim::{self, Settings, Stats, Strategy, Wheel},
    App, Fail,
};
use axum::{
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    routing::{get, post, put},
    Json, Router,
};
use rusqlite::{types::Type, Row};
use serde::{de::DeserializeOwned, Deserialize, Serialize};

const MAX_SAVED: i64 = 100;
const PAGE: u32 = 24;

pub fn routes() -> Router<App> {
    Router::new()
        .route("/me", get(auth::me))
        .route("/signup", post(auth::signup))
        .route("/login", post(auth::login))
        .route("/logout", post(auth::logout))
        .route("/builtins", get(|| async { Json(sim::builtins()) }))
        .route("/simulate", post(simulate))
        .route("/strategies", get(mine).post(create))
        .route("/strategies/{id}", get(one).put(update).delete(remove))
        .route("/strategies/{id}/published", put(publish))
        .route("/public", get(public))
        .fallback(|| async { Fail(StatusCode::NOT_FOUND, "No such API route.".into()) })
}

#[derive(Deserialize)]
struct SimRequest {
    strategy: Strategy,
    settings: Settings,
}

#[derive(Serialize)]
struct Compared {
    key: &'static str,
    name: &'static str,
    stats: Stats,
}

#[derive(Serialize)]
struct SimResponse {
    #[serde(flatten)]
    report: sim::Report,
    /// The classic systems at the same settings.
    compare: Vec<Compared>,
}

async fn simulate(State(app): State<App>, Json(q): Json<SimRequest>) -> Result<Json<SimResponse>, Fail> {
    q.settings.check().map_err(Fail::bad)?;
    q.strategy.check().map_err(Fail::bad)?;
    q.strategy.check_wheel(q.settings.wheel).map_err(Fail::bad)?;
    app.heavy(move || {
        let compare = sim::builtins().into_iter().map(|b| Compared { key: b.key, name: b.name, stats: sim::quick_stats(&b.strategy, &q.settings) }).collect();
        SimResponse { report: sim::report(&q.strategy, &q.settings), compare }
    })
    .await
    .map(Json)
}

#[derive(Deserialize)]
struct Draft {
    name: String,
    #[serde(default)]
    notes: String,
    strategy: Strategy,
    settings: Settings,
}

#[derive(Serialize)]
struct Saved {
    id: i64,
    author: String,
    name: String,
    notes: String,
    strategy: Strategy,
    settings: Settings,
    /// Results at the standard settings, so that public strategies can be compared fairly.
    stats: Stats,
    published: bool,
    updated: i64,
}

const SELECT: &str = "SELECT s.id, u.username, s.name, s.notes, s.strategy, s.settings, s.stats, s.published, s.updated FROM strategies s JOIN users u ON u.id = s.user_id";

fn saved(r: &Row) -> rusqlite::Result<Saved> {
    fn json<T: DeserializeOwned>(r: &Row, i: usize) -> rusqlite::Result<T> {
        serde_json::from_str(&r.get::<_, String>(i)?).map_err(|e| rusqlite::Error::FromSqlConversionFailure(i, Type::Text, Box::new(e)))
    }
    Ok(Saved { id: r.get(0)?, author: r.get(1)?, name: r.get(2)?, notes: r.get(3)?, strategy: json(r, 4)?, settings: json(r, 5)?, stats: json(r, 6)?, published: r.get(7)?, updated: r.get(8)? })
}

/// Checked draft as the columns to store: name, notes, strategy, settings, stats.
async fn prepare(app: &App, d: Draft) -> Result<[String; 5], Fail> {
    let (name, notes) = (d.name.trim().to_string(), d.notes.trim().to_string());
    if name.is_empty() || name.chars().count() > 60 {
        return Err(Fail::bad("Give the strategy a name of up to 60 characters."));
    }
    if notes.chars().count() > 600 {
        return Err(Fail::bad("Keep the notes under 600 characters."));
    }
    d.settings.check().map_err(Fail::bad)?;
    d.strategy.check().map_err(Fail::bad)?;
    d.strategy.check_wheel(d.settings.wheel).map_err(Fail::bad)?;
    let text = |v: serde_json::Result<String>| v.map_err(Fail::internal);
    let (strategy, settings) = (text(serde_json::to_string(&d.strategy))?, text(serde_json::to_string(&d.settings))?);
    // Bets on 00 can only be tested on an American wheel.
    let wheel = if d.strategy.needs_american() { Wheel::American } else { Wheel::European };
    let stats = app.heavy(move || sim::quick_stats(&d.strategy, &Settings { wheel, ..Settings::default() })).await?;
    Ok([name, notes, strategy, settings, text(serde_json::to_string(&stats))?])
}

fn load(app: &App, id: i64) -> Result<Json<Saved>, Fail> {
    Ok(Json(app.db().query_row(&format!("{SELECT} WHERE s.id = ?1"), [id], saved)?))
}

async fn mine(State(app): State<App>, user: User) -> Result<Json<Vec<Saved>>, Fail> {
    let db = app.db();
    let mut q = db.prepare(&format!("{SELECT} WHERE s.user_id = ?1 ORDER BY s.updated DESC, s.id DESC"))?;
    let rows = q.query_map([user.id], saved)?.collect::<Result<_, _>>()?;
    Ok(Json(rows))
}

async fn create(State(app): State<App>, user: User, Json(d): Json<Draft>) -> Result<(StatusCode, Json<Saved>), Fail> {
    let [name, notes, strategy, settings, stats] = prepare(&app, d).await?;
    let id = {
        let db = app.db();
        let count: i64 = db.query_row("SELECT COUNT(*) FROM strategies WHERE user_id = ?1", [user.id], |r| r.get(0))?;
        if count >= MAX_SAVED {
            return Err(Fail::bad(format!("You can save up to {MAX_SAVED} strategies. Delete one to make room.")));
        }
        db.execute(
            "INSERT INTO strategies (user_id, name, notes, strategy, settings, stats, updated) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            (user.id, name, notes, strategy, settings, stats, now()),
        )?;
        db.last_insert_rowid()
    };
    Ok((StatusCode::CREATED, load(&app, id)?))
}

/// Anyone can open a published strategy. Only its owner can open a private one.
async fn one(State(app): State<App>, headers: HeaderMap, Path(id): Path<i64>) -> Result<Json<Saved>, Fail> {
    let viewer = auth::current(&app, &headers)?;
    let s = load(&app, id)?;
    if s.published || viewer.is_some_and(|v| v.username == s.author) { Ok(s) } else { Err(Fail::missing()) }
}

fn changed(rows: usize) -> Result<(), Fail> {
    if rows == 0 { Err(Fail::missing()) } else { Ok(()) }
}

async fn update(State(app): State<App>, user: User, Path(id): Path<i64>, Json(d): Json<Draft>) -> Result<Json<Saved>, Fail> {
    let [name, notes, strategy, settings, stats] = prepare(&app, d).await?;
    changed(app.db().execute(
        "UPDATE strategies SET name = ?1, notes = ?2, strategy = ?3, settings = ?4, stats = ?5, updated = ?6 WHERE id = ?7 AND user_id = ?8",
        (name, notes, strategy, settings, stats, now(), id, user.id),
    )?)?;
    load(&app, id)
}

#[derive(Deserialize)]
struct Publish {
    published: bool,
}

async fn publish(State(app): State<App>, user: User, Path(id): Path<i64>, Json(p): Json<Publish>) -> Result<Json<Saved>, Fail> {
    changed(app.db().execute("UPDATE strategies SET published = ?1, updated = ?2 WHERE id = ?3 AND user_id = ?4", (p.published, now(), id, user.id))?)?;
    load(&app, id)
}

async fn remove(State(app): State<App>, user: User, Path(id): Path<i64>) -> Result<StatusCode, Fail> {
    changed(app.db().execute("DELETE FROM strategies WHERE id = ?1 AND user_id = ?2", (id, user.id))?)?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
struct Filter {
    #[serde(default)]
    q: String,
    #[serde(default)]
    author: String,
    #[serde(default)]
    sort: String,
    #[serde(default)]
    page: u32,
}

#[derive(Serialize)]
struct Page {
    items: Vec<Saved>,
    more: bool,
}

async fn public(State(app): State<App>, Query(f): Query<Filter>) -> Result<Json<Page>, Fail> {
    // The sort column comes from this fixed list, never from the request.
    let order = match f.sort.as_str() {
        "ahead" => "json_extract(s.stats, '$.ahead') DESC",
        "broke" => "json_extract(s.stats, '$.broke') ASC",
        "cost" => "json_extract(s.stats, '$.averageCost') ASC",
        _ => "s.updated DESC",
    };
    let db = app.db();
    let mut q = db.prepare(&format!(
        "{SELECT} WHERE s.published = 1 AND (?1 = '' OR instr(lower(s.name || ' ' || s.notes || ' ' || u.username), lower(?1))) AND (?2 = '' OR u.username = ?2 COLLATE NOCASE) ORDER BY {order}, s.id DESC LIMIT ?3 OFFSET ?4"
    ))?;
    let mut items: Vec<Saved> = q.query_map((f.q.trim(), &f.author, PAGE + 1, f.page.min(10_000) * PAGE), saved)?.collect::<Result<_, _>>()?;
    let more = items.len() > PAGE as usize;
    items.truncate(PAGE as usize);
    Ok(Json(Page { items, more }))
}
