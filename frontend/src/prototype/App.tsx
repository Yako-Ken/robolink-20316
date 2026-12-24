import { useEffect, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent } from 'react';
import cameraDemoUrl from './robot-camera-demo.svg';
import './prototype.css';

/**
 * RoboLink chat-experience prototype (throwaway, in-memory only).
 * Answers: how should the chat, text/image replies, and offline states look?
 * Two layouts share ONE chat state — switching layout never loses messages.
 */

type LayoutId = 'centered' | 'status';
type Role = 'user' | 'bot' | 'system';

interface ProtoMessage {
  id: number;
  role: Role;
  text: string;
  alert?: boolean;
  image?: boolean;
  /** Live mode: same-origin URL returned by the local demo server. */
  imageUrl?: string;
  imageCaption?: string;
  time: string;
}

/* -------- local integration mode (explicit opt-in, never default) -------- */

/** Telemetry shape returned by GET /api/demo/telemetry (hub telemetry). */
interface DemoTelemetry {
  connected: boolean;
  state: string;
  battery: number;
  x: number;
  y: number;
  current_zone: string;
  active_mission_id: number | null;
  queued_count: number;
  e_stop_active: boolean;
  speed: number;
  last_heartbeat_age_sec: number | null;
}

interface DemoChatReply {
  text: string;
  image_url: string | null;
  alert: boolean;
  telemetry?: DemoTelemetry;
}

/**
 * Integration mode is explicitly on only via ?integration=local (or the
 * VITE_ROBOLINK_INTEGRATION=1 dev env). Without it, the original in-browser
 * standalone simulation below is used unchanged as fallback.
 * API calls are relative and reach the loopback Worker through the Vite
 * dev proxy (/api/demo -> http://127.0.0.1:8787); see vite.config.ts.
 */
function isIntegrationMode(): boolean {
  try {
    if (new URLSearchParams(window.location.search).get('integration') === 'local') return true;
  } catch {
    /* non-browser env: fall through to env flag */
  }
  return import.meta.env.VITE_ROBOLINK_INTEGRATION === '1';
}

const TELEMETRY_POLL_MS = 1500;

async function fetchDemoTelemetry(signal?: AbortSignal): Promise<DemoTelemetry> {
  const res = await fetch('/api/demo/telemetry', { signal });
  if (!res.ok) throw new Error(`telemetry ${res.status}`);
  return (await res.json()) as DemoTelemetry;
}

async function postDemoChat(text: string): Promise<DemoChatReply> {
  const res = await fetch('/api/demo/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
  });
  if (!res.ok) throw new Error(`chat ${res.status}`);
  return (await res.json()) as DemoChatReply;
}

const LAYOUTS: Array<{ id: LayoutId; label: string; hint: string }> = [
  { id: 'centered', label: 'محادثة مركزية', hint: 'عمود واحد وسط الشاشة — الأبسط والأقرب للمحادثات المألوفة.' },
  { id: 'status', label: 'محادثة + لوحة حالة', hint: 'لوحة جانبية تعرض حالة الروبوت (اتصال، بطارية، موقع) بجوار المحادثة.' },
];

const SIM_DELAY_MS = 1100;

function formatTime(d: Date): string {
  return new Intl.DateTimeFormat('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' }).format(d);
}

function nowTime(): string {
  return formatTime(new Date());
}

interface BotReply {
  text: string;
  withImage: boolean;
  alert: boolean;
}

function botReply(input: string, online: boolean): BotReply {
  const t = input.trim();

  const wantsImage = /(صورة|صور|كاميرا|كامير|التقط|أرني|ارني|شوف|عرض)/.test(t);
  if (wantsImage) {
    if (online) {
      return {
        text: 'تمام، التقطتُ لقطة من الكاميرا الأمامية الآن. هذه صورة تجريبية للممر أمامي — أرى رفوفًا على الجانبين وصندوقًا في المنتصف (رقم 07) محاطًا بدائرة التحديد.',
        withImage: true,
        alert: false,
      };
    }
    return {
      text: 'لا أستطيع جلب صورة من الكاميرا الآن، لأن الروبوت غير متصل حاليًا. طلبات الصورة تحتاج اتصالًا مباشرًا بوحدة الكاميرا.\n جرّب إعادة توصيل الروبوت من مفتاح «حالة الاتصال» أعلى الصفحة، ثم اطلب الصورة من جديد.',
      withImage: false,
      alert: true,
    };
  }

  if (/(بطارية|بطاريه|شحن)/.test(t)) {
    return online
      ? { text: 'حالة بطاريتي: 92% — تكفي تقريبًا ليوم عمل كامل. لا أحتاج الشحن الآن.', withImage: false, alert: false }
      : { text: 'آخر قيمة معروفة قبل الانقطاع: 92%. لا أستطيع قراءة البطارية الآن لأن الروبوت غير متصل، لكن المحادثة هنا ما زالت تعمل كمحاكاة.', withImage: false, alert: false };
  }

  if (/(أين|اين|موقع|مكانك|مكان)/.test(t)) {
    return online
      ? { text: 'أنا الآن في منطقة الشحن بجوار ممر الرفوف A/B، أنتظر المهمة التالية.', withImage: false, alert: false }
      : { text: 'آخر موقع معروف: منطقة الشحن بجوار ممر الرفوف A/B. موقعي الحالي غير مؤكد أثناء الانقطاع.', withImage: false, alert: false };
  }

  if (/(سلام|مرحب|أهلا|اهلا|هلا)/.test(t)) {
    return {
      text: 'أهلًا بك! اسألني عن البطارية أو موقعي، أو اطلب «صورة من الكاميرا» لأريك ما أراه.',
      withImage: false,
      alert: false,
    };
  }

  if (/(شكر|يعطيك)/.test(t)) {
    return { text: 'العفو! أنا جاهز لأي طلب آخر.', withImage: false, alert: false };
  }

  if (online) {
    return {
      text: `استلمت رسالتك: «${t}». في هذا النموذج التجريبي أردّ فورًا كنص، ويمكنني أيضًا إرسال صورة من الكاميرا إذا طلبتَ ذلك.`,
      withImage: false,
      alert: false,
    };
  }
  return {
    text: `وصلتني رسالتك («${t}») داخل محاكاة المحادثة، لكن انتبه: الروبوت غير متصل الآن، لذا لا أستطيع تنفيذ أوامر حركة أو جلب صور. المحادثة النصية هنا تظل تعمل للتجربة.`,
    withImage: false,
    alert: false,
  };
}

/* ---------------- small inline icons (no emoji, no extra deps) ---------------- */

function BotIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <rect x="4" y="8" width="16" height="11" rx="2.5" />
      <path d="M12 8V4M12 4h.01" />
      <circle cx="9" cy="13.5" r="1" fill="currentColor" stroke="none" />
      <circle cx="15" cy="13.5" r="1" fill="currentColor" stroke="none" />
      <path d="M9.5 16.5h5" />
    </svg>
  );
}

function UserIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <circle cx="12" cy="8" r="3.5" />
      <path d="M5 20c1.2-3.2 3.8-4.8 7-4.8s5.8 1.6 7 4.8" />
    </svg>
  );
}

function CameraIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M4 8h3l2-2.5h6L17 8h3v11H4z" />
      <circle cx="12" cy="13.5" r="3.2" />
    </svg>
  );
}

/* ---------------- subcomponents ---------------- */

interface ChatPanelProps {
  messages: ProtoMessage[];
  pending: boolean;
  online: boolean;
  draft: string;
  onDraftChange: (v: string) => void;
  onSubmit: () => void;
  onQuickAsk: (text: string) => void;
  onReset: () => void;
  onAnalyzeImage?: (file: File) => void;
  cameraAccess?: { key: string; setKey: (value: string) => void; capture: () => void };
}

function ChatPanel({ messages, pending, online, draft, onDraftChange, onSubmit, onQuickAsk, onReset, onAnalyzeImage, cameraAccess }: ChatPanelProps) {
  const logRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    // Scroll only the log container (never the window) to the latest message.
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [messages, pending]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit();
  };

  return (
    <section className="rlp-panel rlp-chat-panel" aria-label="لوحة المحادثة">
      <div className="rlp-chat-head">
        <h2>{cameraAccess ? 'نتائج الصور' : 'محادثة الروبوت التجريبي'}</h2>
        <span className={`rlp-conn-pill${online ? '' : ' off'}`}>
          <span className={`rlp-conn-dot ${online ? 'on' : 'off'}`} aria-hidden="true" />
          {online ? 'متصل' : 'غير متصل'}
        </span>
        <button type="button" className="rlp-chip" onClick={onReset} disabled={pending} title="مسح المحادثة والبدء من جديد">
          محادثة جديدة
        </button>
      </div>

      <div className="rlp-log" ref={logRef} role="log" aria-live="polite" aria-label="سجل المحادثة">
        {messages.map((m) => {
          if (m.role === 'system') {
            return (
              <div key={m.id} className="rlp-system">
                {m.text}
              </div>
            );
          }
          const isBot = m.role === 'bot';
          return (
            <div key={m.id} className={`rlp-msg ${isBot ? 'rlp-msg--bot' : 'rlp-msg--user'}`}>
              <span className="rlp-avatar" aria-hidden="true">
                {isBot ? <BotIcon /> : <UserIcon />}
              </span>
              <div className={`rlp-bubble${m.alert ? ' rlp-bubble-alert' : ''}`}>
                <p>
                  <span className="rlp-sr-only">{isBot ? 'الروبوت: ' : 'أنت: '}</span>
                  {m.text}
                </p>
                {m.image && (
                  <figure className="rlp-msg-image">
                    <img src={m.imageUrl ?? cameraDemoUrl} onLoad={() => {
                      const log = logRef.current;
                      if (log && m.id === messages.at(-1)?.id) log.scrollTop = log.scrollHeight;
                    }} alt={m.imageCaption ?? 'لقطة تجريبية من كاميرا الروبوت'} />
                    <figcaption className="rlp-img-caption">
                      <span>{m.imageCaption ?? 'لقطة تجريبية — كاميرا الروبوت CAM 01'}</span>
                      <span>{m.time}</span>
                    </figcaption>
                  </figure>
                )}
                <span className="rlp-msg-time">{m.time}</span>
              </div>
            </div>
          );
        })}

        {pending && (
          <div className="rlp-msg rlp-msg--bot" aria-live="polite">
            <span className="rlp-avatar" aria-hidden="true">
              <BotIcon />
            </span>
            <div className="rlp-bubble rlp-typing">
              <span className="rlp-typing-dots" aria-hidden="true">
                <span /> <span /> <span />
              </span>
              <span className="rlp-typing-label">الروبوت يكتب الآن…</span>
            </div>
          </div>
        )}
        <div />
      </div>

      <div className="rlp-composer">
        <div className="rlp-chips" aria-label="طلبات سريعة">
          {onAnalyzeImage && (
            <>
              <input hidden ref={imageInputRef} type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = '';
                if (file) onAnalyzeImage(file);
              }} />
              <button type="button" className="rlp-chip rlp-chip--camera" disabled={pending} onClick={() => imageInputRef.current?.click()}>
                <CameraIcon /> ارفع صورة للتحليل
              </button>
            </>
          )}
          {cameraAccess ? <>
            {online && <input className="rlp-input rlp-camera-key" type="password" aria-label="كود وصول الكاميرا" placeholder="كود وصول الكاميرا" value={cameraAccess.key} onChange={(event) => cameraAccess.setKey(event.target.value)} />}
            <button type="button" className="rlp-chip" disabled={pending || !online || !cameraAccess.key.trim()} onClick={cameraAccess.capture}>
              <CameraIcon /> اطلب صورة من الروبوت
            </button>
          </> : <>
          <button type="button" className="rlp-chip rlp-chip--camera" disabled={pending} onClick={() => onQuickAsk('أرني صورة من الكاميرا')}>
            <CameraIcon /> اطلب صورة من الكاميرا
          </button>
          <button type="button" className="rlp-chip" disabled={pending} onClick={() => onQuickAsk('ما حالة البطارية؟')}>
            ما حالة البطارية؟
          </button>
          <button type="button" className="rlp-chip" disabled={pending} onClick={() => onQuickAsk('أين أنت الآن؟')}>
            أين أنت الآن؟
          </button>
          </>}
        </div>
        {!cameraAccess && <form className="rlp-form" onSubmit={handleSubmit}>
          <label className="rlp-sr-only" htmlFor="rlp-chat-input">
            اكتب رسالة إلى الروبوت
          </label>
          <input
            id="rlp-chat-input"
            ref={inputRef}
            className="rlp-input"
            type="text"
            value={draft}
            autoComplete="off"
            placeholder="اكتب رسالة… جرّب: أرني صورة من الكاميرا"
            onChange={(e) => onDraftChange(e.target.value)}
          />
          <button type="submit" className="rlp-send" disabled={pending || !draft.trim()} aria-label="إرسال الرسالة">
            {pending ? 'جارٍ الإرسال…' : 'إرسال'}
          </button>
        </form>}
      </div>
    </section>
  );
}

interface StatusPanelProps {
  online: boolean;
  lastCapture: string | null;
  /** Live mode: real telemetry polled from the local demo server. */
  telemetry?: DemoTelemetry | null;
  share?: boolean;
}

function StatusPanel({ online, lastCapture, telemetry, share }: StatusPanelProps) {
  const live = telemetry !== undefined;
  const battery = telemetry?.battery ?? 92;
  const zone = telemetry?.current_zone ?? 'منطقة الشحن · ممر A/B';
  const heartbeat = live
    ? telemetry == null
      ? 'تعذّر الاتصال بخادم التكامل'
      : telemetry.last_heartbeat_age_sec == null
        ? 'لا نبضة بعد'
        : `قبل ${telemetry.last_heartbeat_age_sec} ثانية`
    : online
      ? 'الآن'
      : 'متوقفة (انقطع الاتصال)';
  return (
    <aside className="rlp-panel rlp-status-panel" aria-label="لوحة حالة الروبوت">
      <div>
        <h2>حالة الروبوت RL-20316</h2>
        <p className="rlp-status-sub">
          {share ? 'حالة اتصال كاميرا الروبوت بالموقع.' : live
            ? 'قيم حية من خادم التكامل المحلي عبر اتصال الروبوت التجريبي — تتحدث مع كل قياس.'
            : 'قياسات تجريبية ثابتة لهذا النموذج — تتوقف قيم الاتصال والكاميرا عند الفصل.'}
        </p>
      </div>
      <dl className="rlp-stat-list">
        <div className="rlp-stat">
          <dt>الاتصال</dt>
          <dd>{online ? 'متصل' : 'غير متصل'}</dd>
        </div>
        <div className="rlp-stat">
          <dt>الكاميرا الأمامية</dt>
          <dd>{online ? 'جاهزة CAM 01' : 'غير متاحة'}</dd>
        </div>
        {!share && <>
        <div className="rlp-stat" style={{ display: 'block' }}>
          <dt>البطارية</dt>
          <dd style={{ textAlign: 'start' }}>{battery}%</dd>
          <div className="rlp-battery-bar" role="img" aria-label={`مستوى البطارية ${battery} بالمئة`}>
            <div className="rlp-battery-fill" style={{ width: `${Math.max(0, Math.min(100, battery))}%` }} />
          </div>
        </div>
        <div className="rlp-stat">
          <dt>الموقع</dt>
          <dd>{zone}</dd>
        </div>
        <div className="rlp-stat">
          <dt>آخر نبضة</dt>
          <dd>{heartbeat}</dd>
        </div>
        </>}
        <div className="rlp-stat">
          <dt>آخر لقطة كاميرا</dt>
          <dd>{lastCapture ?? 'لا لقطة بعد في هذه الجلسة'}</dd>
        </div>
      </dl>
      <p className="rlp-status-note">
        {share ? 'تقدر تحلل صورة مرفوعة في أي وقت. طلب لقطة يحتاج كاميرا متصلة وكود الوصول.' : online
          ? ' الروبوت متصل: يمكن طلب الصور والاستفسار عن حالته من المحادثة.'
          : ' الروبوت غير متصل: المحادثة النصية ما زالت تعمل هنا، لكن الكاميرا والحالة الحية متعذرتان حتى إعادة الاتصال.'}
      </p>
    </aside>
  );
}

/* ---------------- main prototype app ---------------- */

export function PrototypeApp() {
  // Explicit opt-in only (?integration=local); otherwise standalone fallback.
  const [live] = useState<boolean>(() => isIntegrationMode());
  const share = import.meta.env.VITE_ROBOLINK_SHARE === '1';
  const [vision] = useState(() => share || new URLSearchParams(window.location.search).get('vision') === 'local');
  const [layout, setLayout] = useState<LayoutId>('centered');
  const [online, setOnline] = useState<boolean>(() => !live && !share);
  const [cameraKey, setCameraKey] = useState('');
  const [telemetry, setTelemetry] = useState<DemoTelemetry | null>(null);
  const [pending, setPending] = useState<boolean>(false);
  const [draft, setDraft] = useState<string>('');
  const [lastCapture, setLastCapture] = useState<string | null>(null);

  const idRef = useRef<number>(2);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const segRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const liveOnlineRef = useRef<boolean | null>(null);
  const pollInFlightRef = useRef<boolean>(false);

  const nextId = (): number => {
    idRef.current += 1;
    return idRef.current;
  };

  const seedMessages = (firstId: number): ProtoMessage[] =>
    live
      ? [
          {
            id: firstId,
            role: 'bot',
            text: 'أهلًا بك في وضع التكامل المحلي لمحادثة RoboLink. الرسائل هنا تصل فعليًا إلى الخادم المحلي والروبوت التجريبي المتصل به — اسألني عن البطارية أو موقعي، أو اطلب صورة من الكاميرا.',
            time: nowTime(),
          },
          {
            id: firstId + 1,
            role: 'bot',
            text: 'حالة الاتصال أعلى الصفحة حقيقية من قياس الخادم، ولا يوجد مفتاح فصل وهمي في هذا الوضع. بدّل الترتيب بين التخطيطين وستبقى المحادثة كما هي.',
            time: nowTime(),
          },
        ]
      : [
          {
            id: firstId,
            role: 'bot',
            text: 'أهلًا بك في نموذج تجربة محادثة RoboLink. أنا الروبوت التجريبي — اسألني عن البطارية أو موقعي، أو اطلب صورة من الكاميرا.',
            time: nowTime(),
          },
          {
            id: firstId + 1,
            role: 'bot',
            text: 'ملاحظة للمقيّم: هذه محاكاة داخل المتصفح فقط، والحالة كلها في الذاكرة. بدّل الترتيب أو حالة الاتصال من الأعلى وجرّب طلب صورة في الحالتين.',
            time: nowTime(),
          },
        ];

  const previewMessages = (firstId: number): ProtoMessage[] => vision ? [{
    id: firstId,
    role: 'bot',
    text: 'ارفع صورة للتحليل. هتظهر هنا نتيجة اكتشاف الأشخاص والكراتين والصورة بالمربعات. طلبات كاميرا الروبوت منفصلة عن تحليل الملفات.',
    time: nowTime(),
  }] : seedMessages(firstId);

  const [messages, setMessages] = useState<ProtoMessage[]>(() => previewMessages(1));

  const push = (m: Omit<ProtoMessage, 'id' | 'time'> & { time?: string }) => {
    const message = { ...m, id: nextId(), time: m.time ?? nowTime() };
    setMessages((prev) => [...prev, message]);
  };

  useEffect(() => {
    if (!share) return;
    let active = true;
    const poll = async () => {
      try {
        const response = await fetch('/api/vision/robot/status', { cache: 'no-store', signal: AbortSignal.timeout(4000) });
        const result = await response.json() as { connected?: boolean };
        if (active) setOnline(response.ok && result.connected === true);
      } catch {
        if (active) setOnline(false);
      }
    };
    void poll();
    const timer = setInterval(() => void poll(), 4000);
    return () => { active = false; clearInterval(timer); };
  }, [share]);

  // Live mode: poll real server telemetry; the visible connection state is
  // derived from it (never from a local fake toggle).
  useEffect(() => {
    if (!live) return;
    let cancelled = false;
    const poll = async () => {
      if (pollInFlightRef.current) return;
      pollInFlightRef.current = true;
      try {
        const t = await fetchDemoTelemetry();
        if (cancelled) return;
        setTelemetry(t);
        setOnline(t.connected);
        if (liveOnlineRef.current !== null && liveOnlineRef.current !== t.connected) {
          push({
            role: 'system',
            text: t.connected
              ? 'اكتشف الخادم عودة اتصال الروبوت التجريبي — الحالة حية الآن من القياس الفعلي.'
              : 'انقطع اتصال الروبوت التجريبي بالخادم — الكاميرا والحالة الحية متعذرتان حتى عودة الاتصال.',
          });
        }
        liveOnlineRef.current = t.connected;
      } catch {
        if (cancelled) return;
        setTelemetry(null);
        setOnline(false);
        if (liveOnlineRef.current !== null && liveOnlineRef.current !== false) {
          push({
            role: 'system',
            text: 'تعذّر الوصول إلى خادم التكامل المحلي — تحقق من تشغيل عملية التكامل ثم أعد المحاولة.',
          });
        }
        liveOnlineRef.current = false;
      } finally {
        pollInFlightRef.current = false;
      }
    };
    void poll();
    const interval = setInterval(() => void poll(), TELEMETRY_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
    // push is stable enough for this polling lifecycle (refs + setState).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const sendUserText = (raw: string) => {
    const text = raw.trim();
    if (!text || pending) return;
    push({ role: 'user', text });
    setPending(true);

    if (live) {
      void (async () => {
        try {
          const reply = await postDemoChat(text);
          if (reply.telemetry) {
            setTelemetry(reply.telemetry);
            setOnline(reply.telemetry.connected);
            liveOnlineRef.current = reply.telemetry.connected;
          }
          push({
            role: 'bot',
            text: reply.text,
            alert: reply.alert,
            image: reply.image_url != null,
            imageUrl: reply.image_url ?? undefined,
          });
          if (reply.image_url != null) setLastCapture(nowTime());
        } catch {
          push({
            role: 'bot',
            text: 'تعذّر الوصول إلى خادم التكامل المحلي، لذا لم تصل رسالتك إلى الروبوت التجريبي. تأكد من تشغيل التكامل المحلي (الخادم والروبوت التجريبي) ثم حاول من جديد.',
            alert: true,
          });
        } finally {
          setPending(false);
        }
      })();
      return;
    }

    const wasOnline = online;
    timerRef.current = setTimeout(() => {
      const reply = botReply(text, wasOnline);
      push({ role: 'bot', text: reply.text, alert: reply.alert, image: reply.withImage });
      if (reply.withImage) setLastCapture(nowTime());
      setPending(false);
      timerRef.current = null;
    }, SIM_DELAY_MS);
  };

  const handleSubmit = () => {
    const text = draft;
    setDraft('');
    sendUserText(text);
  };

  const analyzeImage = async (file?: File) => {
    if (pending) return;
    if (file && file.size > (share ? 4_000_000 : 8 * 1024 * 1024)) {
      push({ role: 'bot', text: share ? 'أقصى حجم للصورة 4 ميجا.' : 'أقصى حجم للصورة 8 ميجا.', alert: true });
      return;
    }
    push({ role: 'user', text: file ? `حلّل الصورة: ${file.name}` : 'حلّل لقطة من كاميرا الروبوت' });
    setPending(true);
    try {
      const response = await fetch(file ? '/api/vision/detect' : '/api/vision/robot/capture', {
        method: 'POST', body: file, signal: AbortSignal.timeout(90000),
        headers: file ? undefined : { 'X-RoboLink-Camera-Key': cameraKey.trim() },
      });
      const result = await response.json() as { people: number; boxes: number; image_url: string; detail?: string };
      if (!response.ok) throw new Error(result.detail || 'تعذّر تحليل الصورة.');
      push({
        role: 'bot', text: `الأشخاص: ${result.people} · الكراتين: ${result.boxes}`,
        image: true, imageUrl: result.image_url, imageCaption: file ? 'نتيجة الموديل على الصورة المرفوعة' : 'نتيجة الموديل على لقطة كاميرا الروبوت',
      });
      if (!file) setLastCapture(nowTime());
    } catch (error) {
      const message = error instanceof Error && /[\u0600-\u06ff]/.test(error.message)
        ? error.message : 'تعذّر الاتصال بخدمة تحليل الصور. جرّب مرة تانية.';
      push({ role: 'bot', text: message, alert: true });
    } finally {
      setPending(false);
    }
  };

  const handleReset = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setPending(false);
    setLastCapture(null);
    const base = idRef.current + 1;
    idRef.current = base + 1;
    setMessages(previewMessages(base));
  };

  const toggleConnection = () => {
    if (live) return; // live state comes from the server, never a fake toggle
    const nextOnline = !online;
    setOnline(nextOnline);
    push({
      role: 'system',
      text: nextOnline
        ? 'أُعيد الاتصال بالروبوت التجريبي — يمكنك الآن طلب صورة جديدة من الكاميرا.'
        : 'تم فصل الاتصال بالروبوت التجريبي — المحادثة ما زالت تعمل، لكن طلبات الكاميرا ستتعذر مع شرح داخل المحادثة.',
    });
  };

  const selectLayout = (idx: number, focusIt: boolean) => {
    const target = LAYOUTS[(idx + LAYOUTS.length) % LAYOUTS.length];
    setLayout(target.id);
    if (focusIt) segRefs.current[(idx + LAYOUTS.length) % LAYOUTS.length]?.focus();
  };

  const onSegmentKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const idx = LAYOUTS.findIndex((l) => l.id === layout);
    // RTL: ArrowLeft moves to the next item visually, ArrowRight to the previous.
    if (e.key === 'ArrowLeft') { e.preventDefault(); selectLayout(idx + 1, true); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); selectLayout(idx - 1, true); }
    else if (e.key === 'Home') { e.preventDefault(); selectLayout(0, true); }
    else if (e.key === 'End') { e.preventDefault(); selectLayout(LAYOUTS.length - 1, true); }
  };

  const activeHint = LAYOUTS.find((l) => l.id === layout)?.hint ?? '';

  const chatPanel = (
    <ChatPanel
      messages={messages}
      pending={pending}
      online={online}
      draft={draft}
      onDraftChange={setDraft}
      onSubmit={handleSubmit}
      onQuickAsk={sendUserText}
      onReset={handleReset}
      onAnalyzeImage={vision ? analyzeImage : undefined}
      cameraAccess={share ? { key: cameraKey, setKey: setCameraKey, capture: () => void analyzeImage() } : undefined}
    />
  );

  return (
    <div className="rlp-root">
      <header className="rlp-topbar">
        <div className="rlp-topbar-row">
          <div className="rlp-brand">
            <span className="rlp-brand-badge" aria-hidden="true">
              RL
            </span>
            <div>
              <h1>{share ? 'RoboLink — تحليل الصور' : 'RoboLink — تجربة المحادثة والاتصال'}</h1>
              <p>{share ? 'اكتشاف الأشخاص والكراتين من الصور وكاميرا الروبوت' : 'نموذج تفاعلي عربي (RTL) لاختيار ترتيب المحادثة وسلوك عدم الاتصال'}</p>
            </div>
          </div>
          <span className="rlp-proto-badge">
            {vision ? 'تحليل صور بالموديل الحقيقي' : live ? 'تكامل محلي — خادم وروبوت تجريبي حقيقيان' : 'نموذج تجريبي — بيانات وهمية'}
          </span>

          <div className="rlp-controls">
            <div>
              <p className="rlp-control-label" id="rlp-layout-label">ترتيب العرض</p>
              <div
                className="rlp-segments"
                role="radiogroup"
                aria-labelledby="rlp-layout-label"
                onKeyDown={onSegmentKeyDown}
              >
                {LAYOUTS.map((l, i) => (
                  <button
                    key={l.id}
                    ref={(el) => { segRefs.current[i] = el; }}
                    type="button"
                    role="radio"
                    aria-checked={layout === l.id}
                    tabIndex={layout === l.id ? 0 : -1}
                    className="rlp-segment"
                    onClick={() => setLayout(l.id)}
                  >
                    {l.label}
                  </button>
                ))}
              </div>
            </div>

            {live || share ? (
              <div>
                <p className="rlp-control-label" id="rlp-conn-label">حالة اتصال الروبوت (من الخادم)</p>
                <p className="rlp-conn-text" id="rlp-conn-state">
                  <span className={`rlp-conn-dot ${online ? 'on' : 'off'}`} aria-hidden="true" />
                  {online ? 'متصل' : 'غير متصل'}
                </p>
              </div>
            ) : (
              <div>
                <p className="rlp-control-label" id="rlp-conn-label">حالة اتصال الروبوت التجريبي</p>
                <div className="rlp-switch-wrap">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={online}
                    aria-labelledby="rlp-conn-label rlp-conn-state"
                    className="rlp-switch"
                    onClick={toggleConnection}
                  />
                  <span className="rlp-conn-text" id="rlp-conn-state">
                    <span className={`rlp-conn-dot ${online ? 'on' : 'off'}`} aria-hidden="true" />
                    {online ? 'متصل' : 'غير متصل'}
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      <main className={`rlp-stage rlp-stage--${layout}`}>
        {layout === 'status' && (
          <StatusPanel online={online} lastCapture={lastCapture} telemetry={live ? telemetry : undefined} share={share} />
        )}
        {chatPanel}
      </main>

      <p className="rlp-footer" aria-live="polite">
        الترتيب الحالي: <strong>{LAYOUTS.find((l) => l.id === layout)?.label}</strong> — {activeHint}
        {' '}
        {live
          ? 'الحالة تُقرأ من خادم التكامل المحلي، وتبديل الترتيب لا يفقد المحادثة.'
          : 'الحالة في الذاكرة فقط، وتبديل الترتيب لا يفقد المحادثة.'}
      </p>
    </div>
  );
}
