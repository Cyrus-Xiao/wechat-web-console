import { EventEmitter } from 'node:events'
import { WechatyBuilder, type Contact, type Message } from 'wechaty'
import { PuppetNeo } from 'wechaty-puppet-neo'
import { saveContact, saveMessage } from './database.js'

export const botEvents = new EventEmitter()
export const bot = WechatyBuilder.build({
  name: 'wechat-web-console',
  puppet: new PuppetNeo(),
})

export const botState: {
  loggedIn: boolean
  user: string | null
  qrCode: string | null
  scanStatus: string
  lastError: string | null
} = {
  loggedIn: false,
  user: null,
  qrCode: null,
  scanStatus: 'idle',
  lastError: null,
}

function publish(type: string, data: unknown = {}) {
  botEvents.emit('event', { type, data, emittedAt: new Date().toISOString() })
}

bot.on('scan', (qrcode, status) => {
  botState.qrCode = qrcode || null
  botState.scanStatus = String(status)
  publish('scan', { qrcode: botState.qrCode, status: botState.scanStatus })
})

bot.on('login', (user: Contact) => {
  botState.loggedIn = true
  botState.user = user.name()
  botState.qrCode = null
  botState.lastError = null
  publish('login', { user: botState.user })
  console.log('Wechaty login:', user.toString())
})

bot.on('logout', (user: Contact) => {
  botState.loggedIn = false
  botState.user = null
  publish('logout', { user: user.toString() })
})

bot.on('error', (error: Error) => {
  botState.lastError = error.message
  console.error('Wechaty error:', error)
  publish('error', { message: error.message })
})

async function handleIncomingMessage(msg: Message) {
  // Only persist messages received from another account. Do not call msg.room()
  // here: Neo 0.1.1's current scope is direct text messaging, and room payload
  // support is not assumed by this service.
  if (msg.self()) return

  const sender = msg.from()
  if (!sender) return

  const contactId = sender.id
  const displayName = sender.name() || contactId
  const content = msg.text() ?? ''
  const createdAt = msg.date() ?? new Date()
  const messageType = String(msg.type())

  await saveContact(contactId, displayName)
  const saved = await saveMessage({
    wechatMessageId: msg.id,
    contactId,
    direction: 'inbound',
    messageType,
    content,
    createdAt,
  })

  if (saved) publish('message', { ...saved, contact_name: displayName })
}

bot.on('message', (msg: Message) => {
  void handleIncomingMessage(msg).catch(error => {
    console.error('Failed to process incoming message:', error)
    publish('processing_error', { message: String(error) })
  })
})

export async function sendText(contactId: string, content: string) {
  if (!botState.loggedIn) throw new Error('WeChat account is not logged in')
  const contact = bot.Contact.load(contactId)
  await contact.say(content)

  // Save outgoing API messages ourselves. The message event handler skips self messages
  // to avoid duplicate records.
  const displayName = contact.name() || contactId
  await saveContact(contactId, displayName)
  const saved = await saveMessage({
    contactId,
    direction: 'outbound',
    messageType: 'text',
    content,
    createdAt: new Date(),
  })
  if (saved) publish('message', { ...saved, contact_name: displayName })
  return saved
}
