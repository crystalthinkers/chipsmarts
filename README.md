# ChipSmarts

Learn roulette on a play-money table, then test any betting strategy against the real odds. React front end, Rust simulator.

It runs in two ways from the same code:

- **In the browser only.** The Rust engine is compiled to WebAssembly and runs in the page. Strategies are saved in the visitor's browser and shared by link. GitHub Pages hosts this version.
- **With the Rust server.** Adds accounts, saved strategies in SQLite and a public library.

## Browser-only version

You need Node 22+ and stable Rust with the WebAssembly target (`rustup target add wasm32-unknown-unknown`).

```sh
cd web
npm install
npm run wasm
npm run dev -- --mode pages
```

Every push to `main` runs the tests, builds the site and deploys it to GitHub Pages (`.github/workflows/pages.yml`).

## Server version

You also need a C compiler for SQLite.

```sh
cd web && npm install && npm run build
cd ../server && cargo run --release
```

Open http://localhost:8080. While developing, keep `cargo run` going and run `npm run dev` in `web/`.

Tests: `cargo test --release`.

## Server settings (environment variables)

| Name | Default | Purpose |
| --- | --- | --- |
| `ADDR` | `127.0.0.1:8080` | Address to listen on |
| `PORT` | not set | If set, listen on all addresses at this port instead of `ADDR` |
| `DATABASE_PATH` | `chipsmarts.db` | SQLite file, created on first run |
| `WEB_DIR` | `../web/dist` | Built front end |
| `SECURE_COOKIE` | `false` | Set to `true` when served over HTTPS |

## Put it online

The Dockerfile builds one image. Mount a volume at `/data` to keep the database, and put an HTTPS proxy in front, because the image only sends sign-in cookies over HTTPS.

    docker build -t chipsmarts .
    docker run -p 8080:8080 -v chipsmarts:/data chipsmarts

### Railway

1. Create a project from this GitHub repo. Railway finds the Dockerfile.
2. Attach a volume to the service at `/data`.
3. Add the variable `RAILWAY_RUN_UID=0`, because Railway mounts volumes as root.
4. Under Settings, Networking, generate a domain.

Before opening sign-ups to the public, add rate limiting by IP address at the proxy, a way to reset passwords, and a way to report published strategies.

## Layout

- `engine/`: wheel, strategy rules, simulator and tests
- `wasm/`: runs the engine inside a web page
- `server/src/auth.rs`: accounts and sessions
- `server/src/api.rs`: simulation, saved strategies, public library
- `web/src/Practice.tsx`: the practice table and coach
- `web/src/table.ts`: every split, street, corner and six line
- `web/src/money.tsx`: starting amount and the bets that suit it
- `web/src/Lab.tsx`: strategy builder
- `web/src/Results.tsx`: percentages and charts

## API

| Route | Purpose |
| --- | --- |
| `POST /api/signup`, `/api/login`, `/api/logout`; `GET /api/me` | Accounts |
| `GET /api/builtins` | The eight classic systems |
| `POST /api/simulate` | Run a strategy: `{ strategy, settings }` |
| `POST /api/sizes` | Compare opening bets: `{ strategy, settings, openings }` |
| `POST /api/coach` | The next bet and why: `{ strategy, settings, pockets }` |
| `GET, POST /api/strategies` | List or save your own |
| `GET, PUT, DELETE /api/strategies/{id}` | Open, change or delete one |
| `PUT /api/strategies/{id}/published` | Publish or unpublish: `{ published }` |
| `GET /api/public?q=&author=&sort=&page=` | Published strategies |
