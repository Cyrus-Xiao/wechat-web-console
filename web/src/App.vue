<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import QRCode from 'qrcode'

type Conversation = { contact_id: string; display_name: string; last_message: string | null; last_direction: string | null; last_message_at: string | null }
type ChatMessage = { id: number; contact_id: string; direction: 'inbound' | 'outbound'; content: string; created_at: string; message_type: string }

const apiBase = ref(localStorage.getItem('wechat_api_base') || 'http://127.0.0.1:3000')
const token = ref(localStorage.getItem('wechat_api_token') || '')
const connected = ref(false)
const loggedIn = ref(false)
const account = ref('')
const qrImage = ref('')
const scanStatus = ref('idle')
const errorText = ref('')
const conversations = ref<Conversation[]>([])
const selected = ref<Conversation | null>(null)
const messages = ref<ChatMessage[]>([])
const draft = ref('')
const busy = ref(false)
let ws: WebSocket | null = null

const api = computed(() => apiBase.value.replace(/\/$/, ''))

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${api.value}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token.value}`, 'Content-Type': 'application/json', ...(init.headers || {}) },
  })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`)
  return data as T
}

async function refreshStatus() {
  const status = await request<any>('/api/status')
  loggedIn.value = status.loggedIn
  account.value = status.user || ''
  scanStatus.value = status.scanStatus || 'idle'
  if (status.qrCode) await setQr(status.qrCode)
  else qrImage.value = ''
  if (status.lastError) errorText.value = status.lastError
}

async function setQr(value: string) {
  qrImage.value = await QRCode.toDataURL(value, { width: 240, margin: 2 })
}

async function loadConversations() {
  conversations.value = await request<Conversation[]>('/api/conversations')
}

async function loadMessages(conversation: Conversation) {
  selected.value = conversation
  messages.value = await request<ChatMessage[]>(`/api/conversations/${encodeURIComponent(conversation.contact_id)}/messages?limit=100`)
}

function connectWs() {
  ws?.close()
  ws = new WebSocket(`${api.value.replace(/^http/, 'ws')}/ws`)
  ws.onopen = () => ws?.send(JSON.stringify({ type: 'auth', token: token.value }))
  ws.onmessage = async event => {
    const payload = JSON.parse(event.data)
    if (payload.type === 'connected') {
      connected.value = true
      loggedIn.value = payload.data.loggedIn
      account.value = payload.data.user || ''
      if (payload.data.qrCode) await setQr(payload.data.qrCode)
    }
    if (payload.type === 'scan') {
      scanStatus.value = payload.data.status
      if (payload.data.qrcode) await setQr(payload.data.qrcode)
    }
    if (payload.type === 'login') {
      loggedIn.value = true
      account.value = payload.data.user
      qrImage.value = ''
      await loadConversations()
    }
    if (payload.type === 'logout') loggedIn.value = false
    if (payload.type === 'message') {
      await loadConversations()
      if (selected.value?.contact_id === payload.data.contact_id) {
        messages.value.push(payload.data)
      }
    }
    if (payload.type === 'error' || payload.type === 'processing_error') errorText.value = payload.data.message
  }
  ws.onclose = () => { connected.value = false }
  ws.onerror = () => { errorText.value = 'WebSocket 连接失败' }
}

async function loginToConsole() {
  errorText.value = ''
  try {
    localStorage.setItem('wechat_api_base', apiBase.value)
    localStorage.setItem('wechat_api_token', token.value)
    await refreshStatus()
    await loadConversations()
    connectWs()
  } catch (error) { errorText.value = String(error) }
}

async function sendMessage() {
  if (!selected.value || !draft.value.trim() || busy.value) return
  busy.value = true
  errorText.value = ''
  try {
    const text = draft.value.trim()
    await request('/api/messages/send', { method: 'POST', body: JSON.stringify({ contactId: selected.value.contact_id, text }) })
    draft.value = ''
    messages.value = await request<ChatMessage[]>(`/api/conversations/${encodeURIComponent(selected.value.contact_id)}/messages?limit=100`)
    await loadConversations()
  } catch (error) { errorText.value = String(error) }
  finally { busy.value = false }
}

onBeforeUnmount(() => ws?.close())
</script>

<template>
  <main class="shell">
    <header class="topbar"><div><div class="eyebrow">WECHATY · PUPPET NEO</div><h1>微信 Web 管理台</h1></div><div class="connection"><span :class="['dot', connected ? 'online' : '']"></span>{{ connected ? 'API 已连接' : '未连接' }} · {{ loggedIn ? '微信已登录' : '等待微信登录' }}</div></header>

    <section v-if="!token || !connected" class="setup panel">
      <h2>连接微信服务</h2>
      <label>API 地址<input v-model="apiBase" placeholder="http://127.0.0.1:3000" /></label>
      <label>API Token<input v-model="token" type="password" placeholder="输入服务端 API_TOKEN" /></label>
      <button @click="loginToConsole">连接服务</button>
      <p class="hint">Token 只保存在当前浏览器。请勿在不可信设备上保存。</p>
    </section>

    <section v-else class="workspace">
      <aside class="sidebar panel">
        <div class="side-heading"><div><h2>会话</h2><p>{{ conversations.length }} 个已记录联系人</p></div><button class="secondary" @click="loadConversations">刷新</button></div>
        <div v-if="!conversations.length" class="empty small">还没有收到私聊消息</div>
        <button v-for="item in conversations" :key="item.contact_id" class="conversation" :class="{ active: selected?.contact_id === item.contact_id }" @click="loadMessages(item)">
          <span class="avatar">{{ (item.display_name || '?').slice(0, 1) }}</span><span class="conv-copy"><strong>{{ item.display_name }}</strong><small>{{ item.last_message || '暂无消息' }}</small></span>
        </button>
        <div class="qr-box" v-if="qrImage"><h3>微信扫码登录</h3><img :src="qrImage" alt="微信登录二维码"/><small>请使用手机微信扫描二维码</small></div>
        <div class="qr-box" v-else-if="!loggedIn"><h3>等待二维码</h3><small>请确认后端已启动</small></div>
      </aside>

      <section class="chat panel">
        <template v-if="selected">
          <div class="chat-heading"><div><h2>{{ selected.display_name }}</h2><p>{{ selected.contact_id }}</p></div><span class="tag">私聊</span></div>
          <div class="message-list">
            <div v-for="message in messages" :key="message.id" :class="['message-row', message.direction]">
              <div class="bubble"><div>{{ message.content }}</div><time>{{ new Date(message.created_at).toLocaleString() }}</time></div>
            </div>
          </div>
          <form class="composer" @submit.prevent="sendMessage"><textarea v-model="draft" placeholder="输入消息…" rows="2" @keydown.enter.exact.prevent="sendMessage"></textarea><button :disabled="busy || !draft.trim()">发送</button></form>
        </template>
        <div v-else class="empty"><div class="empty-icon">✉</div><h2>选择一个会话</h2><p>收到的微信私聊消息会显示在左侧</p></div>
      </section>
    </section>
    <p v-if="errorText" class="error">{{ errorText }}</p>
    <footer>单账号 · Vue 3 · Express · PostgreSQL · WebSocket</footer>
  </main>
</template>
