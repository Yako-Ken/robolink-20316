import { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Bot,
  Check,
  MapPin,
  Pencil,
  Plus,
  Square,
  X,
} from 'lucide-react';
import type { Telemetry, WarehouseMarker } from '../types';

interface WarehouseMapProps {
  telemetry: Telemetry;
  markers: WarehouseMarker[];
  onTeleop: (direction: string) => void;
  onMoveMarker: (id: number, x: number, y: number) => void;
  onDeleteMarker: (id: number) => void;
  onOpenQr: () => void;
}

export function WarehouseMap({
  telemetry,
  markers,
  onTeleop,
  onMoveMarker,
  onDeleteMarker,
  onOpenQr,
}: WarehouseMapProps) {
  const [editMode, setEditMode] = useState(false);
  const [draggingId, setDraggingId] = useState<number | null>(null);
  const [localCoords, setLocalCoords] = useState<Record<number, { x: number; y: number }>>({});
  const canvasRef = useRef<HTMLDivElement | null>(null);

  const isBlocked = telemetry.state === 'BLOCKED' || telemetry.state === 'EMERGENCY_STOPPED';
  const mapStations = markers.filter((m) => m.category === 'SECTION' || m.category === 'LINE');

  const getCoordsFromPointer = (clientX: number, clientY: number) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return { x: 50, y: 50 };
    const x = Math.max(8, Math.min(92, ((clientX - rect.left) / rect.width) * 100));
    const y = Math.max(12, Math.min(88, ((clientY - rect.top) / rect.height) * 100));
    return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!editMode || draggingId === null) return;
    const pos = getCoordsFromPointer(e.clientX, e.clientY);
    setLocalCoords((prev) => ({ ...prev, [draggingId]: pos }));
  };

  const handlePointerUp = () => {
    if (draggingId === null) return;
    const pos = localCoords[draggingId];
    if (pos) {
      onMoveMarker(draggingId, pos.x, pos.y);
    }
    setDraggingId(null);
  };

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-sky-900/50 bg-white dark:bg-[#0d1b38] shadow-sm overflow-hidden">
      <div className="flex items-center justify-between bg-[#1e3a8a] dark:bg-[#132957] px-4 py-2.5 text-white">
        <div className="flex items-center gap-2">
          <MapPin className="h-4 w-4 text-sky-300" />
          <h2 className="text-sm font-bold">خريطة المستودع التفاعلية</h2>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setEditMode((e) => !e)}
            className={`flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold transition cursor-pointer ${
              editMode
                ? 'bg-emerald-500 text-white'
                : 'bg-white/15 hover:bg-white/25 text-sky-100'
            }`}
          >
            {editMode ? <Check className="h-3.5 w-3.5" /> : <Pencil className="h-3.5 w-3.5" />}
            <span>{editMode ? 'حفظ الأماكن' : 'تعديل الأماكن'}</span>
          </button>
        </div>
      </div>

      <div className="p-3.5 space-y-3">
        <div
          ref={canvasRef}
          dir="ltr"
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={handlePointerUp}
          className={`relative h-56 w-full rounded-xl border bg-slate-50 dark:bg-[#071126] overflow-hidden select-none ${
            editMode
              ? 'border-sky-500 ring-2 ring-sky-500/20'
              : 'border-slate-200 dark:border-sky-900/60'
          }`}
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(100,116,139,0.1) 1px, transparent 1px), linear-gradient(to bottom, rgba(100,116,139,0.1) 1px, transparent 1px)',
            backgroundSize: '20px 20px',
          }}
        >
          {mapStations.length === 0 && (
            <div
              dir="rtl"
              className="absolute inset-0 flex flex-col items-center justify-center p-4 text-center"
            >
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                لا توجد أقسام أو خطوط مضافة بعد على الخريطة.
              </p>
              <button
                type="button"
                onClick={onOpenQr}
                className="mt-2 flex items-center gap-1 rounded-lg bg-[#1e3a8a] dark:bg-sky-600 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>أضف أول قسم أو خط إنتاج من منشئ QR</span>
              </button>
            </div>
          )}

          {mapStations.map((m) => {
            const pos = localCoords[m.id] || { x: m.x, y: m.y };
            const isSection = m.category === 'SECTION';
            return (
              <div
                key={m.id}
                onPointerDown={(e) => {
                  if (!editMode) return;
                  e.stopPropagation();
                  setDraggingId(m.id);
                }}
                style={{
                  left: `${pos.x}%`,
                  top: `${pos.y}%`,
                  transform: 'translate(-50%, -50%)',
                }}
                className={`absolute flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold shadow-xs ${
                  isSection
                    ? 'border-sky-500/40 bg-sky-500/15 text-sky-700 dark:text-sky-200'
                    : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-200'
                } ${editMode ? 'cursor-grab active:cursor-grabbing ring-1 ring-sky-400/50' : ''}`}
              >
                <span>{m.label}</span>
                {editMode && (
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => onDeleteMarker(m.id)}
                    className="rounded-full bg-rose-500 p-0.5 text-white hover:bg-rose-600 cursor-pointer"
                    title="حذف"
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                )}
              </div>
            );
          })}

          {telemetry.connected && (
            <div
              style={{
                left: `${Math.min(94, Math.max(6, telemetry.x))}%`,
                top: `${Math.min(90, Math.max(10, telemetry.y))}%`,
                transform: 'translate(-50%, -50%)',
              }}
              className="pointer-events-none absolute z-10 transition-all duration-300 ease-linear"
            >
              <div className="relative flex items-center justify-center">
                <span
                  className={`absolute h-9 w-9 rounded-full animate-ping opacity-40 ${
                    isBlocked ? 'bg-red-500' : 'bg-sky-500'
                  }`}
                />
                <div
                  className={`relative flex h-8 w-8 items-center justify-center rounded-full border-2 border-white shadow-lg ${
                    isBlocked ? 'bg-red-600' : 'bg-[#1e3a8a] dark:bg-sky-500'
                  } text-white`}
                >
                  <Bot className="h-4 w-4" />
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-sky-900/40 bg-slate-50 dark:bg-[#09152e] px-3 py-2">
          <div>
            <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
              التحكم اليدوي (Teleop)
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {editMode ? 'اسحب الأقسام لتغيير أماكنها على الخريطة' : 'تحريك مباشر للروبوت'}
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
