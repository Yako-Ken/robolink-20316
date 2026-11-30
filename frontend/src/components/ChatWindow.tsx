import { useEffect, useRef, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  ChevronUp,
  Loader2,
  MessageSquare,
  Package,
  RotateCcw,
  Send,
  User as UserIcon,
} from 'lucide-react';
import { API_BASE } from '../api/client';
import type { ChatMessage, InputConfig, Mission, QuickReply } from '../types';

interface ChatWindowProps {
  messages: ChatMessage[];
  inputConfig: InputConfig;
  quickReplies: QuickReply[];
  missions: Mission[];
  sending: boolean;
  botTyping: boolean;
  onSendMessage: (text: string, isQuickReply?: boolean) => void;
  onResetChat: () => void;
}

const MISSION_STEPS = [
  { key: 'MOVING_TO_PICKUP', label: 'التحرك للرف' },
  { key: 'SCANNING_BOX', label: 'فحص الكود' },
  { key: 'WAITING_FOR_LOAD', label: 'انتظار التحميل' },
  { key: 'MOVING_TO_DELIVERY', label: 'جاري التوصيل' },
  { key: 'DELIVERED', label: 'تم التسليم' },
];

function getStepIndex(status: string): number {
  const idx = MISSION_STEPS.findIndex((s) => s.key === status);
  if (status === 'QUEUED') return -1;
  return idx;
}

export function ChatWindow({
  messages,
  inputConfig,
  quickReplies,
  missions,
  sending,
  botTyping,
  onSendMessage,
  onResetChat,
}: ChatWindowProps) {
  const [draft, setDraft] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const inputWrapperRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, quickReplies, botTyping]);

  useEffect(() => {
    if (inputConfig.allow_text) {
      inputRef.current?.focus();
    }
  }, [inputConfig]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (inputWrapperRef.current && !inputWrapperRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim() || sending || botTyping) return;
    setMenuOpen(false);
    onSendMessage(draft.trim(), false);
    setDraft('');
  };

  const getChipClass = (variant: QuickReply['variant']) => {
    switch (variant) {
      case 'primary':
        return 'bg-[#1e3a8a] hover:bg-[#1d4ed8] dark:bg-sky-600 dark:hover:bg-sky-500 text-white border-transparent shadow-sm';
      case 'success':
        return 'bg-emerald-600 hover:bg-emerald-500 text-white border-transparent shadow-sm';
      case 'danger':
        return 'bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/50 dark:hover:bg-rose-900/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800';
      default:
        return 'bg-white hover:bg-slate-50 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-100 border-slate-200 dark:border-slate-700';
    }
  };

  return (
    <div className="flex h-[calc(100vh-8.5rem)] min-h-[540px] flex-col rounded-2xl border border-slate-200 dark:border-sky-900/50 bg-white dark:bg-[#0d1b38] shadow-md overflow-hidden">
      {/* Navy Card Header */}
      <div className="flex items-center justify-between bg-[#1e3a8a] dark:bg-[#132957] px-4 py-3 text-white">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/15">
            <MessageSquare className="h-4 w-4 text-sky-200" />
          </div>
          <div>
            <h2 className="text-sm font-bold">مركز أوامر الروبوت التفاعلي</h2>
            <p className="text-[11px] text-sky-200/85">
              محادثة موجهة بردود مبرمجة + إدخال السكشن ورقم الكرتونة
            </p>
          </div>
        </div>

        <button
          onClick={onResetChat}
          className="flex items-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/20 px-2.5 py-1.5 text-xs font-semibold text-sky-100 transition cursor-pointer"
          title="بدء محادثة جديدة"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">محادثة جديدة</span>
        </button>
      </div>

      {/* Chat Messages Stream */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-slate-50/60 dark:bg-[#071126]/60">
        {messages.map((msg) => {
          const isBot = msg.sender === 'bot';
          // Resolve live mission status if this message has a mission card
          const liveMission =
            msg.card_type === 'mission_progress' && msg.card_data?.id
              ? missions.find((m) => m.id === msg.card_data?.id) || (msg.card_data as Mission)
              : null;

          return (
            <div
              key={msg.id}
              className={`flex items-end gap-2.5 ${isBot ? 'justify-start' : 'justify-end'}`}
            >
              {isBot && (
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#1e3a8a] dark:bg-sky-600 text-white shadow-sm">
                  <Bot className="h-4 w-4" />
                </div>
              )}

              <div
                className={`max-w-[85%] sm:max-w-[75%] space-y-2 rounded-2xl px-4 py-3 text-sm leading-relaxed shadow-xs ${
                  isBot
                    ? 'rounded-br-sm bg-white dark:bg-[#13254a] text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-sky-900/50'
                    : 'rounded-bl-sm bg-[#2563eb] dark:bg-sky-600 text-white'
                }`}
              >
                <p className="whitespace-pre-line">{msg.text}</p>

                {/* In-chat Hazard Photo Card */}
                {msg.card_type === 'hazard' && msg.card_data?.image_url && (
                  <div className="mt-2 overflow-hidden rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/40 dark:bg-rose-950/30">
                    <img
                      src={`${API_BASE}${msg.card_data.image_url}`}
                      alt={msg.card_data.title || 'Hazard'}
                      className="h-44 w-full object-cover"
                    />
                    <div className="flex items-center justify-between px-3 py-2 text-xs">
                      <span className="font-bold text-rose-700 dark:text-rose-300">
                        📍 {msg.card_data.location}
                      </span>
                      <span className="font-mono-tech text-[11px] text-slate-500 dark:text-slate-400">
                        #{msg.card_data.id}
                      </span>
                    </div>
                  </div>
                )}

                {/* In-chat Live Mission 5-Step Progress Card */}
                {liveMission && (
                  <div className="mt-2 rounded-xl border border-slate-200 dark:border-sky-800/50 bg-slate-50 dark:bg-[#09152e] p-3">
                    <div className="mb-2 flex items-center justify-between text-xs font-bold">
                      <span className="flex items-center gap-1.5 text-[#1e3a8a] dark:text-sky-300">
                        <Package className="h-3.5 w-3.5" />
                        سكشن {liveMission.section} • {liveMission.box_name || 'صندوق'} #{liveMission.box_id}
                      </span>
                      <span className="text-slate-500 dark:text-slate-400">
                        ➔ {liveMission.destination}
                      </span>
                    </div>

                    {liveMission.status === 'FAILED' || liveMission.status === 'E_STOPPED' ? (
                      <div className="rounded-lg bg-rose-500/15 px-2.5 py-1.5 text-xs font-bold text-rose-600 dark:text-rose-300">
                        ❌ {liveMission.failure_reason || liveMission.status}
                      </div>
                    ) : (
                      <div className="grid grid-cols-5 gap-1 pt-1">
                        {MISSION_STEPS.map((step, idx) => {
                          const currentIdx = getStepIndex(liveMission.status);
                          const done = currentIdx >= idx;
                          const active = currentIdx === idx && liveMission.status !== 'DELIVERED';
                          return (
                            <div key={step.key} className="flex flex-col items-center text-center">
                              <div
                                className={`flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-bold transition ${
                                  done
                                    ? 'bg-emerald-600 text-white'
                                    : 'bg-slate-200 dark:bg-slate-800 text-slate-500'
                                } ${active ? 'ring-2 ring-sky-400 animate-pulse' : ''}`}
                              >
                                {done ? <CheckCircle2 className="h-3.5 w-3.5" /> : idx + 1}
                              </div>
                              <span className="mt-1 text-[10px] font-semibold text-slate-600 dark:text-slate-300 leading-tight">
                                {step.label}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* Inline Action Buttons inside Bot Bubble (Confirm Load, Resolve Hazard, Resume E-Stop) */}
                {isBot &&
                  msg.quick_replies &&
                  msg.quick_replies.some(
                    (qr) =>
                      qr.value.startsWith('CONFIRM_LOAD:') ||
                      qr.value.startsWith('RESOLVE_HAZARD:') ||
                      qr.value === 'RESUME_ESTOP'
                  ) && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {msg.quick_replies
                        .filter((qr) => {
                          if (qr.value.startsWith('CONFIRM_LOAD:')) {
                            const mId = Number(qr.value.split(':')[1]);
                            const m = missions.find((x) => x.id === mId);
                            return m ? m.status === 'WAITING_FOR_LOAD' : false;
                          }
                          return qr.value.startsWith('RESOLVE_HAZARD:') || qr.value === 'RESUME_ESTOP';
                        })
                        .map((qr) => (
                          <button
                            key={qr.value}
                            type="button"
                            disabled={sending}
                            onClick={() => onSendMessage(qr.value, true)}
                            className={`rounded-xl border px-3.5 py-2 text-xs font-bold transition active:scale-95 disabled:opacity-50 cursor-pointer ${getChipClass(
                              qr.variant
                            )}`}
                          >
                            {qr.label}
                          </button>
                        ))}
                    </div>
                  )}

                <span
                  className={`block text-[10px] ${
                    isBot ? 'text-slate-400' : 'text-sky-100/80'
                  }`}
                >
                  {new Date(msg.created_at).toLocaleTimeString('ar-EG', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>

              {!isBot && (
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200">
                  <UserIcon className="h-4 w-4" />
                </div>
              )}
            </div>
          );
        })}

        {/* Natural Bot Typing Indicator */}
        {botTyping && (
          <div className="flex items-end gap-2.5 justify-start">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#1e3a8a] dark:bg-sky-600 text-white shadow-sm">
              <Bot className="h-4 w-4 animate-pulse" />
            </div>
            <div className="flex items-center gap-2 rounded-2xl rounded-br-sm bg-white dark:bg-[#13254a] px-4 py-3 border border-slate-200 dark:border-sky-900/50 shadow-xs">
              <span className="flex gap-1">
                <span className="h-2 w-2 rounded-full bg-[#1e3a8a] dark:bg-sky-400 animate-bounce [animation-delay:-0.3s]" />
                <span className="h-2 w-2 rounded-full bg-[#1e3a8a] dark:bg-sky-400 animate-bounce [animation-delay:-0.15s]" />
                <span className="h-2 w-2 rounded-full bg-[#1e3a8a] dark:bg-sky-400 animate-bounce" />
              </span>
              <span className="text-xs font-semibold text-slate-500 dark:text-sky-200/80">
                الروبوت يكتب الآن...
              </span>
            </div>
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {/* Click-on-Input Popup Menu + Text Input Bar */}
      <div
        ref={inputWrapperRef}
        className="relative border-t border-slate-200 dark:border-sky-900/50 bg-white dark:bg-[#0d1b38] p-3"
      >
        {/* Floating Options Menu when clicking the input box */}
        {menuOpen && quickReplies.length > 0 && !botTyping && (
          <div className="absolute bottom-full left-3 right-3 mb-2 rounded-2xl border border-slate-200 dark:border-sky-800/70 bg-white dark:bg-[#0f2147] p-3 shadow-xl z-20">
            <div className="mb-2 flex items-center justify-between text-[11px] font-bold text-slate-500 dark:text-sky-300">
              <span>اختر أمراً لإرساله للروبوت:</span>
              <button
                type="button"
                onClick={() => setMenuOpen(false)}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-white cursor-pointer"
              >
                إغلاق
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {quickReplies.map((qr) => (
                <button
                  key={`${qr.value}-${qr.label}`}
                  type="button"
                  disabled={sending}
                  onClick={() => {
                    setMenuOpen(false);
                    onSendMessage(qr.value, true);
                  }}
                  className={`rounded-xl border px-3.5 py-2 text-xs font-bold transition active:scale-95 disabled:opacity-50 cursor-pointer ${getChipClass(
                    qr.variant
                  )}`}
                >
                  {qr.label}
                </button>
              ))}
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition cursor-pointer ${
              menuOpen
                ? 'border-[#1e3a8a] bg-[#1e3a8a] text-white dark:bg-sky-600 dark:border-sky-500'
                : 'border-slate-300 dark:border-sky-800/70 bg-slate-50 dark:bg-[#071126] text-slate-600 dark:text-sky-300 hover:bg-slate-100'
            }`}
            title="عرض الاختيارات السريعة"
          >
            <ChevronUp className={`h-4 w-4 transition-transform ${menuOpen ? 'rotate-180' : ''}`} />
          </button>

          <input
            ref={inputRef}
            type="text"
            inputMode={inputConfig.input_type === 'number' ? 'numeric' : 'text'}
            value={draft}
            onFocus={() => {
              if (quickReplies.length > 0) setMenuOpen(true);
            }}
            onClick={() => {
              if (quickReplies.length > 0) setMenuOpen(true);
            }}
            onChange={(e) => {
              setDraft(e.target.value);
              if (e.target.value.trim()) setMenuOpen(false);
            }}
            placeholder={inputConfig.placeholder}
            className="flex-1 rounded-xl border border-slate-300 dark:border-sky-800/70 bg-slate-50 dark:bg-[#071126] px-4 py-2.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
          />
          <button
            type="submit"
            disabled={!draft.trim() || sending || botTyping}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#1e3a8a] hover:bg-[#1d4ed8] dark:bg-sky-600 dark:hover:bg-sky-500 text-white transition disabled:opacity-40 cursor-pointer"
            title="إرسال"
          >
            {sending || botTyping ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </button>
        </form>
      </div>
    </div>
  );
}
