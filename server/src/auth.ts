import type { Request, Response, NextFunction } from 'express'
import { timingSafeEqual } from 'node:crypto'

const token = process.env.API_TOKEN
if (!token || token.length < 32) {
  throw new Error('API_TOKEN must be configured and at least 32 characters long')
}

function safeEqual(a: string, b: string) {
  const left = Buffer.from(a)
  const right = Buffer.from(b)
  return left.length === right.length && timingSafeEqual(left, right)
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const header = req.header('authorization') ?? ''
  const supplied = header.startsWith('Bearer ') ? header.slice(7) : ''
  if (!safeEqual(supplied, token!)) {
    res.status(401).json({ error: 'Unauthorized' })
    return
  }
  next()
}

export function isValidToken(value: unknown): value is string {
  return typeof value === 'string' && safeEqual(value, token!)
}
