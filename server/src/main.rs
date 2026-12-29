mod api;
mod auth;
mod sim;

use axum::{
    http::{header, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use rusqlite::Connection;
use std::{
    collections::HashMap,
    env,
    sync::{Arc, Mutex, MutexGuard},
    time::{SystemTime, UNIX_EPOCH},
};
use tokio::sync::Semaphore;
use tower_http::{
    limit::RequestBodyLimitLayer,
    services::{ServeDir, ServeFile},
    set_header::SetResponseHeaderLayer,
};

#[derive(Clone)]
pub struct App(Arc<Inner>);

pub struct Inner {
    db: Mutex<Connection>,
    /// Limits simulations and password hashing to the number of CPU cores.
    pub cpu: Semaphore,
    /// Failed sign-ins per username: count and start of the window.
    pub failures: Mutex<HashMap<String, (u32, i64)>>,
    pub secure_cookie: bool,
}

impl std::ops::Deref for App {
    type Target = Inner;
    fn deref(&self) -> &Inner {
        &self.0
    }
}

impl Inner {
    pub fn db(&self) -> MutexGuard<'_, Connection> {
        self.db.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Run heavy work off the async threads, a few jobs at a time.
    pub async fn heavy<T: Send + 'static>(&self, work: impl FnOnce() -> T + Send + 'static) -> Result<T, Fail> {
        let _permit = self.cpu.acquire().await.map_err(Fail::internal)?;
        tokio::task::spawn_blocking(work).await.map_err(Fail::internal)
    }
}

pub struct Fail(pub StatusCode, pub String);

impl Fail {
    pub fn bad(message: impl Into<String>) -> Self {
        Fail(StatusCode::BAD_REQUEST, message.into())
    }
    pub fn missing() -> Self {
        Fail(StatusCode::NOT_FOUND, "That strategy or player doesn't exist, or isn't public.".into())
    }
    pub fn internal(e: impl std::fmt::Display) -> Self {
        eprintln!("error: {e}");
        Fail(StatusCode::INTERNAL_SERVER_ERROR, "Something went wrong on the server. Please try again.".into())
    }
}

impl From<rusqlite::Error> for Fail {
    fn from(e: rusqlite::Error) -> Self {
        if e == rusqlite::Error::QueryReturnedNoRows { Fail::missing() } else { Fail::internal(e) }
    }
}

impl IntoResponse for Fail {
    fn into_response(self) -> Response {
        (self.0, Json(serde_json::json!({ "error": self.1 }))).into_response()
    }
}

pub fn now() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs() as i64)
}

const SCHEMA: &str = "
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password TEXT NOT NULL,
  created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS strategies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  notes TEXT NOT NULL,
  strategy TEXT NOT NULL,
  settings TEXT NOT NULL,
  stats TEXT NOT NULL,
  published INTEGER NOT NULL DEFAULT 0,
  updated INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS strategies_by_user ON strategies(user_id);
CREATE INDEX IF NOT EXISTS strategies_public ON strategies(published, updated);
";

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let var = |name: &str, default: &str| env::var(name).unwrap_or_else(|_| default.into());
    let db = Connection::open(var("DATABASE_PATH", "pockets.db"))?;
    db.execute_batch(SCHEMA)?;
    db.execute("DELETE FROM sessions WHERE expires < ?1", [now()])?;

    let app = App(Arc::new(Inner {
        db: Mutex::new(db),
        cpu: Semaphore::new(std::thread::available_parallelism().map_or(2, |n| n.get())),
        failures: Mutex::default(),
        secure_cookie: var("SECURE_COOKIE", "false") == "true",
    }));

    let web = var("WEB_DIR", "../web/dist");
    let site = ServeDir::new(&web).fallback(ServeFile::new(format!("{web}/index.html")));
    let fixed = |name, value| SetResponseHeaderLayer::if_not_present(name, HeaderValue::from_static(value));
    let router = axum::Router::new()
        .nest("/api", api::routes().with_state(app))
        .fallback_service(site)
        .layer(RequestBodyLimitLayer::new(32 * 1024))
        .layer(fixed(header::X_CONTENT_TYPE_OPTIONS, "nosniff"))
        .layer(fixed(header::REFERRER_POLICY, "same-origin"))
        .layer(fixed(
            header::CONTENT_SECURITY_POLICY,
            "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; frame-ancestors 'none'",
        ));

    // Hosts such as Railway choose the port and pass it in PORT.
    let addr = env::var("PORT").map_or_else(|_| var("ADDR", "127.0.0.1:8080"), |port| format!("0.0.0.0:{port}"));
    let listener = tokio::net::TcpListener::bind(&addr).await?;
    println!("37 Pockets is running at http://{addr}");
    axum::serve(listener, router)
        .with_graceful_shutdown(async {
            let _ = tokio::signal::ctrl_c().await;
        })
        .await?;
    Ok(())
}
