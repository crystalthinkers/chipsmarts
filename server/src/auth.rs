//! Accounts and cookie sessions.

use crate::{now, App, Fail};
use argon2::{
    password_hash::{rand_core::OsRng, PasswordHash, PasswordHasher, PasswordVerifier, SaltString},
    Argon2,
};
use axum::{
    extract::{FromRequestParts, State},
    http::{header, request::Parts, HeaderMap, StatusCode},
    response::IntoResponse,
    Json,
};
use rusqlite::OptionalExtension;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

const COOKIE: &str = "chipsmarts_session";
const SESSION_SECONDS: i64 = 30 * 24 * 3600;
const MAX_FAILURES: u32 = 10;
const FAILURE_WINDOW: i64 = 15 * 60;

#[derive(Serialize)]
pub struct User {
    #[serde(skip)]
    pub id: i64,
    pub username: String,
}

#[derive(Deserialize)]
pub struct Credentials {
    username: String,
    password: String,
    #[serde(default)]
    adult: bool,
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Only a hash of the token is stored, so a leaked database can't be used to sign in.
fn digest(token: &str) -> String {
    hex(&Sha256::digest(token.as_bytes()))
}

fn token(headers: &HeaderMap) -> Option<String> {
    headers
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .flat_map(|v| v.split(';'))
        .find_map(|c| c.trim().strip_prefix(COOKIE)?.strip_prefix('=').map(String::from))
}

pub fn current(app: &App, headers: &HeaderMap) -> Result<Option<User>, Fail> {
    let Some(token) = token(headers) else { return Ok(None) };
    Ok(app
        .db()
        .query_row(
            "SELECT u.id, u.username FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?1 AND s.expires > ?2",
            (digest(&token), now()),
            |r| Ok(User { id: r.get(0)?, username: r.get(1)? }),
        )
        .optional()?)
}

/// Taking a `User` argument makes a route require sign-in.
impl FromRequestParts<App> for User {
    type Rejection = Fail;
    async fn from_request_parts(parts: &mut Parts, app: &App) -> Result<Self, Fail> {
        current(app, &parts.headers)?.ok_or_else(|| Fail(StatusCode::UNAUTHORIZED, "Sign in to do that.".into()))
    }
}

fn cookie(app: &App, value: &str, age: i64) -> [(header::HeaderName, String); 1] {
    let secure = if app.secure_cookie { "; Secure" } else { "" };
    [(header::SET_COOKIE, format!("{COOKIE}={value}; Path=/; HttpOnly; SameSite=Lax; Max-Age={age}{secure}"))]
}

fn open_session(app: &App, user: User) -> Result<impl IntoResponse, Fail> {
    let token = hex(&rand::random::<[u8; 32]>());
    app.db().execute("INSERT INTO sessions (token, user_id, expires) VALUES (?1, ?2, ?3)", (digest(&token), user.id, now() + SESSION_SECONDS))?;
    Ok((cookie(app, &token, SESSION_SECONDS), Json(user)))
}

pub async fn signup(State(app): State<App>, Json(c): Json<Credentials>) -> Result<impl IntoResponse, Fail> {
    let username = c.username.trim().to_string();
    if !(3..=24).contains(&username.len()) || !username.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-') {
        return Err(Fail::bad("Usernames are 3 to 24 letters, digits, hyphens or underscores."));
    }
    if !(10..=200).contains(&c.password.len()) {
        return Err(Fail::bad("Choose a password of at least 10 characters."));
    }
    if !c.adult {
        return Err(Fail::bad("Please confirm that you are of legal gambling age."));
    }
    let hash = app
        .heavy(move || Argon2::default().hash_password(c.password.as_bytes(), &SaltString::generate(&mut OsRng)).map(|h| h.to_string()))
        .await?
        .map_err(Fail::internal)?;
    let id = {
        let db = app.db();
        let added = db.execute("INSERT OR IGNORE INTO users (username, password, created) VALUES (?1, ?2, ?3)", (&username, hash, now()))?;
        if added == 0 {
            return Err(Fail(StatusCode::CONFLICT, "That username is taken.".into()));
        }
        db.last_insert_rowid()
    };
    open_session(&app, User { id, username })
}

pub async fn login(State(app): State<App>, Json(c): Json<Credentials>) -> Result<impl IntoResponse, Fail> {
    let key = c.username.trim().to_lowercase();
    if key.len() > 24 || c.password.len() > 200 {
        return Err(Fail(StatusCode::UNAUTHORIZED, "Wrong username or password.".into()));
    }
    {
        // Count the attempt before checking it, so parallel guesses can't slip through.
        let mut failures = app.failures.lock().unwrap_or_else(|e| e.into_inner());
        failures.retain(|_, (_, since)| now() - *since < FAILURE_WINDOW);
        let entry = failures.entry(key.clone()).or_insert((0, now()));
        if entry.0 >= MAX_FAILURES {
            return Err(Fail(StatusCode::TOO_MANY_REQUESTS, "Too many attempts. Try again in 15 minutes.".into()));
        }
        entry.0 += 1;
    }
    let row = app
        .db()
        .query_row("SELECT id, username, password FROM users WHERE username = ?1", [&key], |r| {
            Ok((User { id: r.get(0)?, username: r.get(1)? }, r.get::<_, String>(2)?))
        })
        .optional()?;
    let (user, stored) = row.map_or((None, None), |(u, h)| (Some(u), Some(h)));
    let correct = app
        .heavy(move || match stored {
            Some(h) => PasswordHash::new(&h).is_ok_and(|h| Argon2::default().verify_password(c.password.as_bytes(), &h).is_ok()),
            None => {
                // Take as long as a real check, so timing doesn't reveal which usernames exist.
                let _ = Argon2::default().hash_password(c.password.as_bytes(), &SaltString::generate(&mut OsRng));
                false
            }
        })
        .await?;
    match user {
        Some(user) if correct => {
            app.failures.lock().unwrap_or_else(|e| e.into_inner()).remove(&key);
            open_session(&app, user)
        }
        _ => Err(Fail(StatusCode::UNAUTHORIZED, "Wrong username or password.".into())),
    }
}

pub async fn logout(State(app): State<App>, headers: HeaderMap) -> Result<impl IntoResponse, Fail> {
    if let Some(token) = token(&headers) {
        app.db().execute("DELETE FROM sessions WHERE token = ?1", [digest(&token)])?;
    }
    Ok((cookie(&app, "", 0), StatusCode::NO_CONTENT))
}

pub async fn me(State(app): State<App>, headers: HeaderMap) -> Result<Json<Option<User>>, Fail> {
    Ok(Json(current(&app, &headers)?))
}
