import { useState } from 'react';
import { Download, QrCode, X } from 'lucide-react';
import { API_BASE } from '../api/client';

interface QrGeneratorModalProps {
  open: boolean;
  onClose: () => void;
}

export function QrGeneratorModal({ open, onClose }: QrGeneratorModalProps) {
  const [category, setCategory] = useState<'SECTION' | 'BOX' | 'LINE' | 'CUSTOM'>('SECTION');
  const [value, setValue] = useState('A');

  if (!open) return null;

  const cleanVal = value.trim().toUpperCase() || 'A';
  const finalCode =
    category === 'SECTION'
      ? `SECTION_${cleanVal}`
      : category === 'BOX'
      ? `BOX_${cleanVal}`
      : category === 'LINE'
      ? `LINE_${cleanVal}`
      : cleanVal;

  const labelMap = {
    SECTION: `Section ${cleanVal}`,
    BOX: `Box #${cleanVal}`,
    LINE: `Production Line ${cleanVal}`,
    CUSTOM: cleanVal,
  };

  const previewUrl = `${API_BASE}/api/qr/generate?code=${encodeURIComponent(finalCode)}&label=${encodeURIComponent(
    labelMap[category]
  )}`;
  const downloadUrl = `${previewUrl}&download=true`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-sky-900/60 bg-white dark:bg-[#0d1b38] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between bg-[#1e3a8a] dark:bg-[#132957] px-5 py-3.5 text-white">
          <div className="flex items-center gap-2">
            <QrCode className="h-5 w-5 text-sky-300" />
            <h3 className="text-sm font-bold">منشئ أكواد الـ QR للروبوت</h3>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1 hover:bg-white/15 transition cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Category Selector */}
          <div>
            <label className="mb-1.5 block text-xs font-bold text-slate-600 dark:text-slate-300">
              نوع العلامة (Marker Type)
            </label>
            <div className="grid grid-cols-4 gap-1.5">
              {[
                { id: 'SECTION', label: 'سكشن', def: 'A' },
                { id: 'BOX', label: 'كرتونة', def: '5' },
                { id: 'LINE', label: 'خط إنتاج', def: '1' },
                { id: 'CUSTOM', label: 'مخصص', def: 'GATE_1' },
              ].map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setCategory(item.id as any);
                    setValue(item.def);
                  }}
                  className={`rounded-xl border py-2 text-xs font-bold transition cursor-pointer ${
                    category === item.id
                      ? 'border-[#1e3a8a] bg-[#1e3a8a] dark:bg-sky-600 dark:border-sky-500 text-white'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#071126] text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {/* Value Input */}
          <div>
            <label className="mb-1.5 block text-xs font-bold text-slate-600 dark:text-slate-300">
              {category === 'SECTION'
                ? 'حرف السكشن (مثال: A, B, C)'
                : category === 'BOX'
                ? 'رقم الكرتونة (مثال: 5, 12)'
                : category === 'LINE'
                ? 'رقم خط الإنتاج (مثال: 1, 2)'
                : 'النص أو الكود المطلوب'}
            </label>
            <input
              type="text"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              className="w-full rounded-xl border border-slate-300 dark:border-sky-800 bg-slate-50 dark:bg-[#071126] px-3.5 py-2 text-sm font-mono-tech text-slate-900 dark:text-white focus:border-sky-500 focus:outline-none"
            />
          </div>

          {/* Live Preview */}
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 dark:border-sky-800 bg-slate-50 dark:bg-[#071126] p-4">
            <img
              src={previewUrl}
              alt={finalCode}
              className="h-56 w-auto rounded-lg shadow-sm"
            />
            <span className="mt-2 font-mono-tech text-xs font-bold text-[#1e3a8a] dark:text-sky-300">
              {finalCode}
            </span>
          </div>

          {/* Download Button */}
          <a
            href={downloadUrl}
            download={`${finalCode}.png`}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 py-2.5 text-sm font-bold text-white shadow-md transition"
          >
            <Download className="h-4 w-4" />
            تحميل صورة الـ QR جاهزة للطباعة
          </a>
        </div>
      </div>
    </div>
  );
}
