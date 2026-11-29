import pg from 'pg'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const { Pool } = pg

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is required')
}

export const pool = new Pool({ connectionString: process.env.DATABASE_URL })

export async function migrate() {
  const here = path.dirname(fileURLToPath(import.meta.url))
  const sql = await readFile(path.resolve(here, '../migrations/001_init.sql'), 'utf8')
  await pool.query(sql)
  console.log('Database migration completed')
}

export async function saveContact(contactId: string, displayName: string) {
  await pool.query(
    `INSERT INTO contacts (contact_id, display_name, last_seen_at, updated_at)
     VALUES ($1, $2, NOW(), NOW())
     ON CONFLICT (contact_id) DO UPDATE SET
       display_name = CASE WHEN EXCLUDED.display_name <> '' THEN EXCLUDED.display_name ELSE contacts.display_name END,
       last_seen_at = NOW(), updated_at = NOW()`,
    [contactId, displayName],
  )
}

export async function saveMessage(input: {
  wechatMessageId?: string
  contactId: string
  direction: 'inbound' | 'outbound'
  messageType: string
  content: string
  createdAt: Date
}) {
  const result = await pool.query(
    `INSERT INTO messages (wechat_message_id, contact_id, direction, message_type, content, created_at)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (wechat_message_id) DO NOTHING
     RETURNING id, wechat_message_id, contact_id, direction, message_type, content, created_at`,
    [input.wechatMessageId ?? null, input.contactId, input.direction, input.messageType, input.content, input.createdAt],
  )
  return result.rows[0] ?? null
}
