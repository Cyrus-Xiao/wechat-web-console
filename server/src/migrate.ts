import 'dotenv/config'
import { migrate, pool } from './database.js'

try {
  await migrate()
} finally {
  await pool.end()
}
