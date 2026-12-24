import { DurableObject } from 'cloudflare:workers'

const MAX_PHOTO_BYTES = 4_000_000
const encoder = new TextEncoder()
const decoder = new TextDecoder()

async function matchesKey(value, secret) {
  if (!secret || !value || value.length > 256) return false
  const [presented, expected] = await Promise.all([value, secret].map((key) =>
    crypto.subtle.digest('SHA-256', encoder.encode(key)),
  ))
  return crypto.subtle.timingSafeEqual(presented, expected)
}

const status = (detail, code) => Response.json({ detail }, { status: code })

export default {
  fetch(request, env) {
    const id = env.CAMERA_LINK.idFromName('robolink-camera')
    return env.CAMERA_LINK.get(id).fetch(request)
  },
}

export class CameraLink extends DurableObject {
  pending = null

  async fetch(request) {
    const path = new URL(request.url).pathname
    const connected = this.ctx.getWebSockets('robot').find((socket) => socket.readyState === WebSocket.OPEN)

    if (path === '/api/vision/robot/status' && request.method === 'GET') {
      return Response.json({ connected: Boolean(connected) }, { headers: { 'Cache-Control': 'no-store' } })
    }

    if (path === '/ws/vision/robot' && request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
      const key = request.headers.get('Authorization')?.match(/^Bearer (.+)$/)?.[1]
      if (!await matchesKey(key, this.env.ROBOLINK_CAMERA_KEY)) return status('كود وصول الكاميرا غير صحيح.', 403)
      if (this.ctx.getWebSockets('robot').some((socket) => socket.readyState === WebSocket.OPEN)) {
        return status('في كاميرا متصلة بالفعل.', 409)
      }
      const { 0: client, 1: server } = new WebSocketPair()
      this.ctx.acceptWebSocket(server, ['robot'])
      return new Response(null, { status: 101, webSocket: client })
    }

    if (path !== '/api/vision/robot/capture' || request.method !== 'POST') return status('المسار غير متاح.', 404)
    const key = request.headers.get('X-RoboLink-Camera-Key')
    if (!await matchesKey(key, this.env.ROBOLINK_CAMERA_KEY)) return status('كود وصول الكاميرا غير صحيح.', 403)
    if (!connected || connected.readyState !== WebSocket.OPEN) return status('كاميرا الروبوت غير متصلة.', 503)
    if (this.pending) return status('في طلب تصوير شغّال بالفعل.', 409)

    const id = crypto.randomUUID().replaceAll('-', '')
    let timer
    let photo
    try {
      photo = await new Promise((resolve) => {
        this.pending = { id, socket: connected, resolve }
        timer = setTimeout(() => resolve(null), 8000)
        connected.send(JSON.stringify({ type: 'capture', id }))
      })
    } catch {
      return status('كاميرا الروبوت فصلت.', 503)
    } finally {
      clearTimeout(timer)
      this.pending = null
    }
    if (photo === null) return status('الكاميرا اتأخرت في إرسال الصورة.', 504)
    if (!photo.byteLength) return status('الروبوت لم يرسل صورة صالحة.', 502)

    try {
      return await fetch(new URL('/api/vision/detect', this.env.ROBOLINK_VISION_ORIGIN), {
        method: 'POST', body: photo, signal: AbortSignal.timeout(30000),
      })
    } catch {
      return status('خدمة تحليل الصور غير متاحة حاليًا.', 503)
    }
  }

  webSocketMessage(socket, message) {
    const pending = this.pending
    if (!pending || pending.socket !== socket || typeof message === 'string') return
    if (decoder.decode(message.slice(0, 32)) !== pending.id) return
    const validLength = message.byteLength > 32 && message.byteLength <= MAX_PHOTO_BYTES + 32
    pending.resolve(validLength ? message.slice(32) : new ArrayBuffer(0))
  }

  webSocketClose(socket) {
    if (this.pending?.socket === socket) this.pending.resolve(new ArrayBuffer(0))
    socket.close()
  }

  webSocketError(socket) {
    if (this.pending?.socket === socket) this.pending.resolve(new ArrayBuffer(0))
    socket.close()
  }
}
