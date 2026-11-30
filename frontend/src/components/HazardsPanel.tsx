import { AlertTriangle, Camera, CheckCircle2, Clock } from 'lucide-react';
import { API_BASE } from '../api/client';
import type { Hazard } from '../types';

interface HazardsPanelProps {
  hazards: Hazard[];
  onResolve: (id: number) => void;
  onSimulateHazard: () => void;
}

export function HazardsPanel({ hazards, onResolve, onSimulateHazard }: HazardsPanelProps) {
  const newCount = hazards.filter((h) => h.status === 'NEW').length;

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-sky-900/50 bg-white dark:bg-[#0d1b38] shadow-sm overflow-hidden">
      {/* Navy Header */}
      <div className="flex items-center justify-between bg-[#1e3a8a] dark:bg-[#132957] px-4 py-2.5 text-white">
        <div className="flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 text-amber-300" />
          <h2 className="text-sm font-bold">سجل المفقودات والعوائق</h2>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={onSimulateHazard}
            className="flex items-center gap-1 rounded-lg bg-white/15 hover:bg-white/25 px-2.5 py-1 text-[11px] font-bold text-sky-100 transition cursor-pointer"
            title="محاكاة التقاط الروبوت لصورة عائق ورفعها للموقع"
          >
            <Camera className="h-3.5 w-3.5" />
            <span>محاكاة تصوير</span>
          </button>
          {newCount > 0 && (
            <span className="rounded-full bg-rose-500 px-2 py-0.5 text-[11px] font-bold text-white animate-pulse">
              {newCount} جديد
            </span>
          )}
        </div>
      </div>

      <div className="max-h-72 overflow-y-auto p-3 space-y-2.5">
        {hazards.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
            لا توجد عوائق أو مفقودات مرصودة حالياً.
          </div>
        ) : (
          hazards.map((h) => (
            <div
              key={h.id}
              className={`flex gap-3 rounded-xl border p-2.5 transition ${
                h.status === 'NEW'
                  ? 'border-rose-200 dark:border-rose-900/50 bg-rose-50/50 dark:bg-rose-950/20'
                  : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 opacity-80'
              }`}
            >
              <img
                src={`${API_BASE}${h.image_url}`}
                alt={h.title}
                className="h-16 w-20 shrink-0 rounded-lg object-cover border border-slate-200 dark:border-slate-700"
              />
              <div className="flex flex-1 flex-col justify-between min-w-0">
                <div>
                  <div className="flex items-center justify-between gap-1">
                    <p className="truncate text-xs font-bold text-slate-800 dark:text-slate-100">
                      {h.title}
                    </p>
                    <span
                      className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                        h.status === 'NEW'
                          ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300'
                          : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                      }`}
                    >
                      {h.status === 'NEW' ? 'عائق جديد' : 'تم الحل'}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                    📍 {h.location}
                  </p>
                </div>

                <div className="mt-1.5 flex items-center justify-between">
                  <span className="flex items-center gap-1 text-[10px] text-slate-400">
                    <Clock className="h-3 w-3" />
                    {new Date(h.created_at).toLocaleTimeString('ar-EG', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>

                  {h.status === 'NEW' ? (
                    <button
                      onClick={() => onResolve(h.id)}
                      className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1 text-[11px] font-bold text-white transition cursor-pointer"
                    >
                      تمت الإزالة
                    </button>
                  ) : (
                    <span className="flex items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="h-3.5 w-3.5" /> تمت المعالجة
                    </span>
                  )}
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
