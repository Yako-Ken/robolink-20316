import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Bot, MapPin, Square } from 'lucide-react';
import type { Telemetry } from '../types';

interface WarehouseMapProps {
  telemetry: Telemetry;
  onTeleop: (direction: string) => void;
}

const ZONES = [
  { id: 'A', label: 'Section A', x: 16, y: 18, color: 'border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300' },
  { id: 'B', label: 'Section B', x: 46, y: 18, color: 'border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300' },
  { id: 'C', label: 'Section C', x: 76, y: 18, color: 'border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300' },
  { id: 'D', label: 'Section D', x: 76, y: 48, color: 'border-indigo-500/40 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300' },
  { id: 'L1', label: 'خط إنتاج 1', x: 24, y: 78, color: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' },
  { id: 'L2', label: 'خط إنتاج 2', x: 68, y: 78, color: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' },
];

export function WarehouseMap({ telemetry, onTeleop }: WarehouseMapProps) {
  const isBlocked = telemetry.state === 'BLOCKED' || telemetry.state === 'EMERGENCY_STOPPED';

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-sky-900/50 bg-white dark:bg-[#0d1b38] shadow-sm overflow-hidden">
      {/* Navy Card Header matching Group 20316 poster */}
      <div className="flex items-center justify-between bg-[#1e3a8a] dark:bg-[#132957] px-4 py-2.5 text-white">
        <div className="flex items-center gap-2">
          <MapPin className="h-4 w-4 text-sky-300" />
          <h2 className="text-sm font-bold">خريطة المستودع والموقع الحي</h2>
        </div>
        <span className="font-mono-tech text-[11px] text-sky-200">
          ({telemetry.x.toFixed(0)}, {telemetry.y.toFixed(0)}) • {telemetry.current_zone}
        </span>
      </div>

      <div className="p-3.5 space-y-3">
        {/* 2D Map Canvas */}
        <div
          dir="ltr"
          className="relative h-56 w-full rounded-xl border border-slate-200 dark:border-sky-900/60 bg-slate-50 dark:bg-[#071126] overflow-hidden"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(100,116,139,0.1) 1px, transparent 1px), linear-gradient(to bottom, rgba(100,116,139,0.1) 1px, transparent 1px)',
            backgroundSize: '20px 20px',
          }}
        >
          {/* Docking Station */}
          <div
            style={{ left: '5%', top: '76%' }}
            className="absolute rounded-lg border border-dashed border-slate-400 dark:border-slate-600 bg-slate-200/60 dark:bg-slate-800/60 px-2 py-1 text-[10px] font-bold text-slate-600 dark:text-slate-300"
          >
            Dock
          </div>

          {/* Warehouse Zones */}
          {ZONES.map((z) => (
            <div
              key={z.id}
              style={{ left: `${z.x}%`, top: `${z.y}%`, transform: 'translate(-50%, -50%)' }}
              className={`absolute rounded-lg border px-2.5 py-1.5 text-[11px] font-bold shadow-xs ${z.color}`}
            >
              {z.label}
            </div>
          ))}

          {/* Live Robot Marker */}
          <div
            style={{
              left: `${Math.min(94, Math.max(6, telemetry.x))}%`,
              top: `${Math.min(90, Math.max(10, telemetry.y))}%`,
              transform: 'translate(-50%, -50%)',
            }}
            className="absolute z-10 transition-all duration-300 ease-linear"
          >
            <div className="relative flex items-center justify-center">
              {telemetry.connected && (
                <span
                  className={`absolute h-9 w-9 rounded-full animate-ping opacity-40 ${
                    isBlocked ? 'bg-red-500' : 'bg-sky-500'
                  }`}
                />
              )}
              <div
                className={`relative flex h-8 w-8 items-center justify-center rounded-full border-2 border-white shadow-lg ${
                  !telemetry.connected
                    ? 'bg-slate-500'
                    : isBlocked
                    ? 'bg-red-600'
                    : 'bg-[#1e3a8a] dark:bg-sky-500'
                } text-white`}
              >
                <Bot className="h-4 w-4" />
              </div>
            </div>
          </div>
        </div>

        {/* Compact Manual Teleoperation D-Pad */}
        <div className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-sky-900/40 bg-slate-50 dark:bg-[#09152e] px-3 py-2">
          <div>
            <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
              التحكم اليدوي (Teleop)
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              تحريك مباشر للروبوت
            </p>
          </div>
          <div dir="ltr" className="grid grid-cols-3 gap-1">
            <div />
            <button
              onClick={() => onTeleop('FORWARD')}
              disabled={!telemetry.connected || telemetry.e_stop_active}
              className="flex h-8 w-8 items-center justify-center rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-sky-50 dark:hover:bg-sky-900/40 text-slate-700 dark:text-sky-200 disabled:opacity-40 cursor-pointer"
              title="أمام"
            >
              <ArrowUp className="h-4 w-4" />
            </button>
            <div />
            <button
              onClick={() => onTeleop('LEFT')}
              disabled={!telemetry.connected || telemetry.e_stop_active}
              className="flex h-8 w-8 items-center justify-center rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-sky-50 dark:hover:bg-sky-900/40 text-slate-700 dark:text-sky-200 disabled:opacity-40 cursor-pointer"
              title="يسار"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <button
              onClick={() => onTeleop('STOP')}
              disabled={!telemetry.connected}
              className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 hover:bg-rose-100 text-rose-600 dark:text-rose-300 disabled:opacity-40 cursor-pointer"
              title="توقف"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
            </button>
            <button
              onClick={() => onTeleop('RIGHT')}
              disabled={!telemetry.connected || telemetry.e_stop_active}
              className="flex h-8 w-8 items-center justify-center rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-sky-50 dark:hover:bg-sky-900/40 text-slate-700 dark:text-sky-200 disabled:opacity-40 cursor-pointer"
              title="يمين"
            >
              <ArrowRight className="h-4 w-4" />
            </button>
            <div />
            <button
              onClick={() => onTeleop('BACKWARD')}
              disabled={!telemetry.connected || telemetry.e_stop_active}
              className="flex h-8 w-8 items-center justify-center rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-sky-50 dark:hover:bg-sky-900/40 text-slate-700 dark:text-sky-200 disabled:opacity-40 cursor-pointer"
              title="خلف"
            >
              <ArrowDown className="h-4 w-4" />
            </button>
            <div />
          </div>
        </div>
      </div>
    </div>
  );
}
