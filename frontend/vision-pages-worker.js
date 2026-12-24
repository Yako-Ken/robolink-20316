const visionRoutes = new Set(['/api/vision/health', '/api/vision/detect'])
const relayRoutes = new Set([
  '/api/vision/robot/status',
  '/api/vision/robot/capture',
  '/ws/vision/robot',
])

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    const vision = visionRoutes.has(url.pathname)
    const relay = relayRoutes.has(url.pathname)
    if (!vision && !relay) return env.ASSETS.fetch(request)

    try {
      const origin = new URL(vision
        ? env.ROBOLINK_VISION_ORIGIN || '__VISION_ORIGIN__'
        : env.ROBOLINK_CAMERA_ORIGIN || '__CAMERA_ORIGIN__')
      if (origin.protocol !== 'https:') throw new Error('HTTPS origin required')
      const upstream = new URL(url.pathname + url.search, origin)
      const response = await fetch(new Request(upstream, request), { redirect: 'manual' })
      return response
    } catch {
      return Response.json({ detail: 'خدمة تحليل الصور غير متاحة حاليًا. جرّب مرة تانية بعد شوية.' }, { status: 503 })
    }
  },
}
