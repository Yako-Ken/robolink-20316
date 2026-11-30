import {
  BatteryCharging,
  BatteryLow,
  Bot,
  LogOut,
  Moon,
  OctagonAlert,
  Play,
  QrCode,
  Sun,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { Telemetry, User } from '../types';

interface TopHeaderProps {
  telemetry: Telemetry;
  user: User;
  darkMode: boolean;
  onToggleTheme: () => void;
  onOpenQr: () => void;
  onEStop: () => void;
  onResetEStop: () => void;
  onLogout: () => void;
}

const STATE_LABELS: Record<string, { label: string; color: string }> = {
  IDLE: {
    label: 'متصل وجاهز',
    color: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
  },
  MOVING_TO_PICKUP: {
    label: 'متجه للمخزن',
    color: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30',
  },
  SCANNING_BOX: {
    label: 'يفحص الكرتونة',
    color: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30',
  },
  WAITING_FOR_LOAD: {
    label: 'بانتظار التحميل',
    color: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
  },
  MOVING_TO_DELIVERY: {
    label: 'جاري التوصيل',
    color: 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border-cyan-500/30',
  },
  BLOCKED: {
    label: 'متوقف لعائق!',
    color: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/40',
  },
  EMERGENCY_STOPPED: {
    label: 'إيقاف طوارئ',
    color: 'bg-red-600/20 text-red-700 dark:text-red-300 border-red-500/50',
  },
  OFFLINE: {
    label: 'غير متصل',
    color: 'bg-slate-500/15 text-slate-600 dark:text-slate-400 border-slate-400/30',
  },
};

export function TopHeader({
  telemetry,
  user,
  darkMode,
  onToggleTheme,
  onOpenQr,
  onEStop,
  onResetEStop,
  onLogout,
}: TopHeaderProps) {
  const statusInfo = STATE_LABELS[telemetry.state] || STATE_LABELS.OFFLINE;
  const lowBattery = telemetry.battery < 20;

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-sky-900/50 bg-[#172e5c] dark:bg-[#09152e]/95 text-white shadow-md backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-2.5">
        {/* Brand & Group Badge */}
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/20 border border-sky-400/40 shadow-inner">
            <Bot className="h-6 w-6 text-sky-300" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base font-extrabold tracking-tight sm:text-lg">
                RoboLink Control
              </h1>
              <span className="rounded-md bg-sky-400/20 px-2 py-0.5 font-mono-tech text-[11px] font-bold text-sky-200 border border-sky-400/30">
                GROUP 20316
              </span>
            </div>
            <p className="text-[11px] text-sky-200/80 hidden sm:block">
              STEM Menofia • Hybrid Robot Chat Operations
            </p>
          </div>
        </div>

        {/* Live Telemetry & Controls */}
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          {/* Connection & State Pill */}
          <div
            className={`flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-bold bg-white/95 dark:bg-slate-900/90 ${statusInfo.color}`}
          >
            {telemetry.connected ? (
              <Wifi className="h-3.5 w-3.5 animate-pulse" />
            ) : (
              <WifiOff className="h-3.5 w-3.5" />
            )}
            <span>{statusInfo.label}</span>
          </div>

          {/* Battery */}
          <div
            className={`flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono-tech text-xs font-bold ${
              lowBattery
                ? 'border-red-400/50 bg-red-500/20 text-red-200 animate-pulse'
                : 'border-sky-400/30 bg-sky-900/50 text-sky-100'
            }`}
          >
            {lowBattery ? (
              <BatteryLow className="h-4 w-4 text-red-300" />
            ) : (
              <BatteryCharging className="h-4 w-4 text-emerald-300" />
            )}
            <span>{telemetry.battery}%</span>
          </div>

          {/* E-STOP or Resume */}
          {telemetry.e_stop_active ? (
            <button
              onClick={onResetEStop}
              className="flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3.5 py-1.5 text-xs font-bold text-white shadow-lg shadow-emerald-900/30 transition active:scale-95 cursor-pointer"
            >
              <Play className="h-4 w-4" />
              <span>استئناف التشغيل</span>
            </button>
          ) : (
            <button
              onClick={onEStop}
              className="flex items-center gap-1.5 rounded-xl bg-red-600 hover:bg-red-500 px-3.5 py-1.5 text-xs font-extrabold text-white shadow-lg shadow-red-950/50 ring-2 ring-red-400/40 transition active:scale-95 cursor-pointer"
              title="إيقاف طوارئ فوري للروبوت"
            >
              <OctagonAlert className="h-4 w-4" />
              <span>E-STOP</span>
            </button>
          )}

          {/* QR Generator Button */}
          <button
            onClick={onOpenQr}
            className="flex items-center gap-1.5 rounded-xl border border-sky-400/30 bg-white/10 hover:bg-white/20 px-3 py-1.5 text-xs font-bold text-sky-100 transition cursor-pointer"
            title="إنشاء وتحميل أكواد QR"
          >
            <QrCode className="h-4 w-4 text-sky-300" />
            <span className="hidden sm:inline">منشئ QR</span>
          </button>

          {/* Theme Switcher */}
          <button
            onClick={onToggleTheme}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-sky-400/30 bg-white/10 hover:bg-white/20 text-sky-100 transition cursor-pointer"
            title={darkMode ? 'التبديل للوضع الفاتح' : 'التبديل للوضع الداكن'}
          >
            {darkMode ? <Sun className="h-4 w-4 text-amber-300" /> : <Moon className="h-4 w-4" />}
          </button>

          {/* User & Logout */}
          <div className="flex items-center gap-2 border-r border-sky-400/20 pr-2">
            <span className="hidden md:inline text-xs font-semibold text-sky-100">
              {user.full_name}
            </span>
            <button
              onClick={onLogout}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-sky-400/20 bg-white/5 hover:bg-rose-500/20 text-sky-200 hover:text-rose-200 transition cursor-pointer"
              title="تسجيل الخروج"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}
