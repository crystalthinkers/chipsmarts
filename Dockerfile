FROM node:22-slim AS web
WORKDIR /web
COPY web/package*.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

FROM rust:1-slim-bookworm AS server
RUN apt-get update && apt-get install -y gcc libc6-dev
WORKDIR /app
COPY Cargo.toml Cargo.lock ./
COPY engine/ engine/
COPY server/ server/
COPY wasm/ wasm/
RUN cargo build --release --locked --target-dir /out

FROM debian:bookworm-slim
RUN useradd --system app && mkdir /data && chown app /data
COPY --from=server /out/release/chipsmarts-server /usr/local/bin/chipsmarts-server
COPY --from=web /web/dist /web
USER app
ENV ADDR=0.0.0.0:8080 WEB_DIR=/web DATABASE_PATH=/data/chipsmarts.db SECURE_COOKIE=true
EXPOSE 8080
CMD ["chipsmarts-server"]
