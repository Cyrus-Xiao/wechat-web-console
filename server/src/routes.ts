import { Router } from 'express'
import { pool } from './database.js'
import { botState, sendText } from './bot.js'

export const router = Router()

router.get('/status', (_req, res) => {
  res.json({
    loggedIn: botState.loggedIn,
    user: botState.user,
    qrCode: botState.qrCode,
    scanStatus: botState.scanStatus,
    lastError: botState.lastError,
  })
})

// This list contains contacts observed in messages, not a guaranteed full WeChat address book.
router.get('/contacts', async (_req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT c.contact_id, c.display_name, c.alias, c.last_seen_at,
              m.content AS last_message, m.created_at AS last_message_at
       FROM contacts c
       LEFT JOIN LATERAL (
         SELECT content, created_at FROM messages
         WHERE contact_id = c.contact_id ORDER BY created_at DESC, id DESC LIMIT 1
       ) m ON TRUE
       ORDER BY COALESCE(m.created_at, c.last_seen_at) DESC`,
    )
    res.json(result.rows)
  } catch (error) { next(error) }
})

router.get('/conversations', async (_req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT c.contact_id, c.display_name,
              m.content AS last_message, m.direction AS last_direction,
              m.created_at AS last_message_at
       FROM contacts c
       LEFT JOIN LATERAL (
         SELECT content, direction, created_at FROM messages
         WHERE contact_id = c.contact_id ORDER BY created_at DESC, id DESC LIMIT 1
       ) m ON TRUE
       ORDER BY m.created_at DESC NULLS LAST, c.last_seen_at DESC`,
    )
    res.json(result.rows)
  } catch (error) { next(error) }
})

router.get('/conversations/:contactId/messages', async (req, res, next) => {
  try {
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200)
    const beforeId = req.query.beforeId ? Number(req.query.beforeId) : null
    const result = await pool.query(
      `SELECT id, wechat_message_id, contact_id, direction, message_type, content, created_at
       FROM messages
       WHERE contact_id = $1 AND ($2::bigint IS NULL OR id < $2)
       ORDER BY id DESC LIMIT $3`,
      [req.params.contactId, beforeId, limit],
    )
    res.json(result.rows.reverse())
  } catch (error) { next(error) }
})

router.post('/messages/send', async (req, res, next) => {
  try {
    const { contactId, text } = req.body ?? {}
    if (typeof contactId !== 'string' || !contactId.trim() || typeof text !== 'string' || !text.trim()) {
      res.status(400).json({ error: 'contactId and non-empty text are required' })
      return
    }
    if (text.length > 5000) {
      res.status(400).json({ error: 'text is too long (max 5000 characters)' })
      return
    }
    const message = await sendText(contactId, text)
    res.status(201).json({ success: true, message })
  } catch (error) { next(error) }
})
