import { useCallback, useEffect, useRef, useState } from 'react';
import { api, WS_BASE } from './api/client';
import { ChatWindow } from './components/ChatWindow';
import { HazardsPanel } from './components/HazardsPanel';
import { QrGeneratorModal } from './components/QrGeneratorModal';
import { TopHeader } from './components/TopHeader';
import { WarehouseMap } from './components/WarehouseMap';
import { AuthPage } from './pages/AuthPage';
import type { ChatMessage, Hazard, InputConfig, Mission, QuickReply, Telemetry, User, WarehouseMarker } from './types';

const DEFAULT_TELEMETRY: Telemetry = {
  connected: false,
  state: 'OFFLINE',
  battery: 92,
  x: 10,
  y: 85,
  current_zone: 'Docking Station',
  active_mission_id: null,
  queued_count: 0,
  e_stop_active: false,
  speed: 60,
  last_heartbeat_age_sec: null,
};

export function App() {
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    return localStorage.getItem('robolink_theme') === 'dark';
  });

  const [user, setUser] = useState<User | null>(() => {
    const saved = localStorage.getItem('robolink_user');
    return saved ? JSON.parse(saved) : null;
  });

  const [telemetry, setTelemetry] = useState<Telemetry>(DEFAULT_TELEMETRY);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputConfig, setInputConfig] = useState<InputConfig>({
    allow_text: false,
    input_type: 'none',
    placeholder: 'اختر من الأزرار أعلاه...',
  });
  const [quickReplies, setQuickReplies] = useState<QuickReply[]>([]);
  const [missions, setMissions] = useState<Mission[]>([]);
  const [hazards, setHazards] = useState<Hazard[]>([]);
  const [markers, setMarkers] = useState<WarehouseMarker[]>([]);
  const [sending, setSending] = useState(false);
  const [botTyping, setBotTyping] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
      localStorage.setItem('robolink_theme', 'dark');
    } else {
      root.classList.remove('dark');
      localStorage.setItem('robolink_theme', 'light');
    }
  }, [darkMode]);

  const loadInitialData = useCallback(async () => {
    try {
      const [chatRes, telRes, missionsRes, hazardsRes, markersRes]: any[] = await Promise.all([
        api.getChatHistory(),
        api.getTelemetry(),
        api.getMissions(),
        api.getHazards(),
        api.getMarkers(),
      ]);
      setMessages(chatRes.messages || []);
      setInputConfig(chatRes.input_config);
      setQuickReplies(chatRes.quick_replies || []);
      setTelemetry(telRes);
      setMissions(missionsRes || []);
      setHazards(hazardsRes || []);
      setMarkers(markersRes || []);
    } catch (err) {
      console.error('Failed to load initial data:', err);
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    loadInitialData();

    let cancelled = false;
    let reconnectTimer: ReturnType<typeof setTimeout>;

    const connectWs = () => {
      if (cancelled) return;
      const ws = new WebSocket(`${WS_BASE}/ws/client`);
      wsRef.current = ws;

      ws.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data);
          const { event: evt, data } = payload;

          if (evt === 'telemetry') {
            setTelemetry(data);
          } else if (evt === 'chat_message') {
            setMessages((prev) => (prev.some((m) => m.id === data.id) ? prev : [...prev, data]));
            if (data.quick_replies && data.quick_replies.length > 0) {
              setQuickReplies(data.quick_replies);
            }
          } else if (evt === 'mission_update') {
            setMissions((prev) => {
              const exists = prev.some((m) => m.id === data.id);
              return exists ? prev.map((m) => (m.id === data.id ? data : m)) : [data, ...prev];
            });
          } else if (evt === 'hazard_new') {
            setHazards((prev) => (prev.some((h) => h.id === data.id) ? prev : [data, ...prev]));
          } else if (evt === 'hazard_update') {
            setHazards((prev) =>
              prev.map((h) => (h.id === data.id ? { ...h, status: data.status } : h))
            );
          } else if (evt === 'markers_updated') {
            api.getMarkers().then((m: any) => setMarkers(m || []));
          }
        } catch (e) {
          console.error('WS parse error:', e);
        }
      };

      ws.onclose = () => {
        if (!cancelled) {
          reconnectTimer = setTimeout(connectWs, 2500);
        }
      };
    };

    connectWs();

    return () => {
      cancelled = true;
      clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, [user, loadInitialData]);

  const handleAuthSuccess = (loggedUser: User, token: string) => {
    localStorage.setItem('robolink_user', JSON.stringify(loggedUser));
    localStorage.setItem('robolink_token', token);
    setUser(loggedUser);
  };

  const handleLogout = () => {
    localStorage.removeItem('robolink_user');
    localStorage.removeItem('robolink_token');
    setUser(null);
  };

  const handleSendMessage = async (text: string, isQuickReply = false) => {
    if (!user) return;
    setSending(true);

    const tempId = -Date.now();
    const friendlyMap: Record<string, string> = {
      START_REQUEST: '📦 طلب كرتونة من المخزن',
      CHECK_STATUS: '🔋 فحص حالة الروبوت',
      VIEW_HAZARDS: '🚨 عرض المفقودات والعوائق',
      CANCEL_FLOW: '❌ إلغاء الطلب',
      RESUME_ESTOP: '🔄 إعادة تشغيل الروبوت (Resume)',
    };
    const optimisticText = friendlyMap[text] || text;

    setMessages((prev) => [
      ...prev,
      {
        id: tempId,
        sender: 'user',
        text: optimisticText,
        quick_replies: [],
        created_at: new Date().toISOString(),
      },
    ]);
    setBotTyping(true);

    try {
      const [res]: any = await Promise.all([
        api.sendChatMessage(text, user.username, isQuickReply),
        new Promise((resolve) => setTimeout(resolve, 900)),
      ]);

      setMessages((prev) => {
        const cleaned = prev.filter((m) => m.id !== tempId);
        if (!cleaned.some((m) => m.id === res.user_message.id)) cleaned.push(res.user_message);
        if (!cleaned.some((m) => m.id === res.bot_message.id)) cleaned.push(res.bot_message);
        return cleaned;
      });
      setInputConfig(res.input_config);
      setQuickReplies(res.quick_replies || []);
      const latestMissions: any = await api.getMissions();
      setMissions(latestMissions || []);
    } catch (err) {
      console.error(err);
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
    } finally {
      setBotTyping(false);
      setSending(false);
    }
  };

  const handleResetChat = async () => {
    const res: any = await api.resetChat();
    setMessages(res.messages || []);
    setInputConfig(res.input_config);
    setQuickReplies(res.quick_replies || []);
  };

  const handleResolveHazard = async (id: number) => {
    await api.resolveHazard(id);
    setHazards((prev) => prev.map((h) => (h.id === id ? { ...h, status: 'RESOLVED' } : h)));
  };

  const handleEStop = async () => {
    const res: any = await api.triggerEStop();
    if (res.telemetry) setTelemetry(res.telemetry);
  };

  const handleResetEStop = async () => {
    const res: any = await api.resetEStop();
    if (res.telemetry) setTelemetry(res.telemetry);
  };

  const handleTeleop = async (direction: string) => {
    await api.sendTeleop(direction, telemetry.speed);
  };

  const handleMoveMarker = async (id: number, x: number, y: number) => {
    setMarkers((prev) => prev.map((m) => (m.id === id ? { ...m, x, y } : m)));
    await api.updateMarker(id, { x, y });
  };

  const handleDeleteMarker = async (id: number) => {
    setMarkers((prev) => prev.filter((m) => m.id !== id));
    await api.deleteMarker(id);
  };

  if (!user) {
    return (
      <AuthPage
        darkMode={darkMode}
        onToggleTheme={() => setDarkMode((d) => !d)}
        onSuccess={handleAuthSuccess}
      />
    );
  }

  return (
    <div
      className={`min-h-screen flex flex-col ${
        darkMode ? 'circuit-bg-dark text-white' : 'circuit-bg-light text-slate-900'
      }`}
    >
      <TopHeader
        telemetry={telemetry}
        user={user}
        darkMode={darkMode}
        onToggleTheme={() => setDarkMode((d) => !d)}
        onOpenQr={() => setQrOpen(true)}
        onEStop={handleEStop}
        onResetEStop={handleResetEStop}
        onLogout={handleLogout}
      />

      <main className="mx-auto w-full max-w-7xl flex-1 p-4">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <section className="lg:col-span-7">
            <ChatWindow
              messages={messages}
              inputConfig={inputConfig}
              quickReplies={quickReplies}
              missions={missions}
              sending={sending}
              botTyping={botTyping}
              onSendMessage={handleSendMessage}
              onResetChat={handleResetChat}
            />
          </section>

          <aside className="space-y-4 lg:col-span-5">
            <WarehouseMap
              telemetry={telemetry}
              markers={markers}
              onTeleop={handleTeleop}
              onMoveMarker={handleMoveMarker}
              onDeleteMarker={handleDeleteMarker}
              onOpenQr={() => setQrOpen(true)}
            />
            <HazardsPanel hazards={hazards} onResolve={handleResolveHazard} />
          </aside>
        </div>
      </main>

      <footer className="border-t border-slate-200 dark:border-sky-900/40 bg-white/70 dark:bg-[#09152e]/80 py-2 text-center text-[11px] font-semibold text-slate-500 dark:text-sky-300/70">
        STEM Menofia • Grade 12 • Semester 1 (2026/2027) • Group 20316 — Reem Ehab, Mayar Amin, Nourseen Ahmed
      </footer>

      <QrGeneratorModal
        open={qrOpen}
        onClose={() => setQrOpen(false)}
        onMarkerSaved={() => api.getMarkers().then((m: any) => setMarkers(m || []))}
      />
    </div>
  );
}

export default App;
