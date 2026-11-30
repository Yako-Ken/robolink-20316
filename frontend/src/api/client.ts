export const API_BASE =
  import.meta.env.VITE_API_URL ||
  (typeof window !== 'undefined' && window.location.port !== '5173'
    ? window.location.origin
    : 'http://localhost:8000');
export const WS_BASE = API_BASE.replace(/^http/, 'ws');

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers || {}),
    },
    ...options,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: 'حدث خطأ في الاتصال بالسيرفر' }));
    throw new Error(err.detail || 'Request failed');
  }
  return res.json();
}

export const api = {
  register: (body: { username: string; full_name: string; password: string; role: string }) =>
    request('/api/auth/register', { method: 'POST', body: JSON.stringify(body) }),

  login: (body: { username: string; password: string }) =>
    request('/api/auth/login', { method: 'POST', body: JSON.stringify(body) }),

  getChatHistory: () => request('/api/chat/history'),

  sendChatMessage: (text: string, username = 'operator', is_quick_reply = false) =>
    request('/api/chat/message', {
      method: 'POST',
      body: JSON.stringify({ text, username, is_quick_reply }),
    }),

  resetChat: () => request('/api/chat/reset', { method: 'POST' }),

  getTelemetry: () => request('/api/robot/telemetry'),
  triggerEStop: () => request('/api/robot/estop', { method: 'POST' }),
  resetEStop: () => request('/api/robot/reset-estop', { method: 'POST' }),
  sendTeleop: (direction: string, speed = 60) =>
    request('/api/robot/teleop', {
      method: 'POST',
      body: JSON.stringify({ direction, speed }),
    }),

  getMissions: () => request('/api/missions'),
  confirmLoad: (missionId: number) =>
    request(`/api/missions/${missionId}/confirm-load`, { method: 'POST' }),

  getHazards: () => request('/api/hazards'),
  resolveHazard: (hazardId: number) =>
    request(`/api/hazards/${hazardId}/resolve`, { method: 'POST' }),

  getMarkers: () => request('/api/markers'),
  createMarker: (body: { code: string; category: string; label: string; x?: number; y?: number }) =>
    request('/api/markers', { method: 'POST', body: JSON.stringify(body) }),
  updateMarker: (id: number, body: { x: number; y: number; label?: string }) =>
    request(`/api/markers/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteMarker: (id: number) =>
    request(`/api/markers/${id}`, { method: 'DELETE' }),
};
