import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import { createServer } from 'node:http'
import { WebSocketServer, WebSocket } from 'ws'
import { isValidToken, requireAuth } from './auth.js'
import { bot, botEvents, botState } from './bot.js'
import { migrate, pool } from './database.js'
import { router } from './routes.js'

const app = express()
const host = process.env.HOST || '127.0.0.1'
const port = Number(process.env.PORT || 3000)
const origins = (process.env.CORS_ORIGINS || 'http://localhost:5173').split(',').map(x => x.trim())

app.use(cors({ origin: origins, credentials: false }))
app.use(express.json({ limit: '1mb' }))
app.get('/health', (_req, res) => res.json({ ok: true }))
app.use('/api', requireAuth, router)
app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('HTTP error:', error)
  res.status(500).json({ error: 'Internal server error' })
})

const server = createServer(app)
const wss = new WebSocketServer({ noServer: true })
const authenticated = new WeakSet<WebSocket>()

server.on('upgrade', (request, socket, head) => {
  const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`)
  if (url.pathname !== '/ws') {
    socket.destroy()
    return
  }
  wss.handleUpgrade(request, socket, head, ws => wss.emit('connection', ws, request))
})

wss.on('connection', ws => {
  let isAuthed = false
  const authTimeout = setTimeout(() => {
    if (!isAuthed) ws.close(4401, 'Authentication required')
  }, 5000)

  ws.on('message', raw => {
    if (isAuthed) return
    try {
      const payload = JSON.parse(raw.toString()) as { type?: string; token?: string }
      if (payload.type !== 'auth' || !isValidToken(payload.token)) {
        ws.close(4401, 'Unauthorized')
        return
      }
      isAuthed = true
      authenticated.add(ws)
      clearTimeout(authTimeout)
      ws.send(JSON.stringify({ type: 'connected', data: { ...botState, qrCode: botState.qrCode } }))
    } catch {
      ws.close(4400, 'Invalid authentication payload')
    }
  })

  ws.on('close', () => clearTimeout(authTimeout))
})

botEvents.on('event', (event: unknown) => {
  const payload = JSON.stringify(event)
  for (const client of wss.clients) {
    if (authenticated.has(client) && client.readyState === WebSocket.OPEN) client.send(payload)
  }
})

async function main() {
  await migrate()
  server.listen(port, host, () => {
    console.log(`HTTP API listening at http://${host}:${port}`)
    console.log(`WebSocket endpoint: ws://${host}:${port}/ws`)
  })
  await bot.start()
}

main().catch(error => {
  console.error('Startup failed:', error)
  process.exitCode = 1
})

async function shutdown() {
  console.log('Shutting down...')
  try { await bot.stop() } catch (error) { console.error('Wechaty stop error:', error) }
  wss.close()
  server.close()
  await pool.end()
}

process.once('SIGINT', () => void shutdown())
process.once('SIGTERM', () => void shutdown())
