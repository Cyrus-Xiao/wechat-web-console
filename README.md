# WeChat Web Console (single account)

A starter implementation using Wechaty + Puppet Neo, Express REST API, authenticated WebSocket events, PostgreSQL persistence, and Vue 3.

## Important scope

Puppet Neo 0.1.1 is treated conservatively: this starter targets QR login and direct text messaging. The contacts list is built from contacts observed in incoming direct messages; it is not claimed to be the complete WeChat address book. Group APIs, media, and historical messages from before the service started are not included.

## 1. PostgreSQL

Create a database and user, for example:

```sql
CREATE USER wechat WITH PASSWORD 'change-me';
CREATE DATABASE wechat OWNER wechat;
```

## 2. Backend

```bash
cd server
cp .env.example .env
# Edit DATABASE_URL and API_TOKEN. Generate token with: openssl rand -hex 32
npm install
npm run db:migrate
npm run dev
```

For production:

```bash
npm run build
npm start
```

The server uses `127.0.0.1` by default. Keep it bound to localhost behind a reverse proxy unless you intentionally need LAN access. Use HTTPS/WSS when accessed beyond localhost.

## 3. Frontend

In another terminal:

```bash
cd web
npm install
npm run dev
```

Open http://localhost:5173. Enter `http://127.0.0.1:3000` and the backend `API_TOKEN`.

## REST API

All `/api/*` endpoints require `Authorization: Bearer <API_TOKEN>`.

- `GET /health` — liveness check (no auth)
- `GET /api/status` — login state and current QR payload
- `GET /api/contacts` — contacts observed in messages
- `GET /api/conversations` — latest message per observed contact
- `GET /api/conversations/:contactId/messages?limit=50&beforeId=123`
- `POST /api/messages/send` — `{ "contactId": "wxid...", "text": "hello" }`
- `WS /ws` — connect, then send `{ "type": "auth", "token": "..." }` as the first frame

WebSocket event types include `scan`, `login`, `logout`, `message`, `error`, and `processing_error`.

## Notes

- Incoming messages and API-sent outgoing messages are persisted in PostgreSQL.
- Message history starts when this service begins receiving messages; it cannot backfill old WeChat history.
- Do not expose the API publicly without HTTPS, a strong token, firewall rules, and ideally a reverse proxy/rate limiter.
- The browser token is visible to the browser user. This is suitable for a trusted internal tool; for multi-user/public deployment, add a real user login/session layer instead of sharing one API token.
- The frontend displays QR login using the QR payload emitted by Wechaty.
