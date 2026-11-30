import { useState } from 'react';
import { Check, Download, Plus, QrCode, X } from 'lucide-react';
import { API_BASE, api } from '../api/client';

interface QrGeneratorModalProps {
  open: boolean;
  onClose: () => void;
  onMarkerSaved: () => void;
}

export function QrGeneratorModal({ open, onClose, onMarkerSaved }: QrGeneratorModalProps) {
  const [category, setCategory] = useState<'SECTION' | 'BOX' | 'LINE'>('SECTION');
  const [value, setValue] = useState('A');
  const [customLabel, setCustomLabel] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  if (!open) return null;

  const cleanVal = value.trim().toUpperCase() || '1';
  const finalCode =
    category === 'SECTION'
      ? `SECTION_${cleanVal}`
      : category === 'BOX'
      ? `BOX_${cleanVal}`
      : `LINE_${cleanVal}`;

  const defaultLabel =
    category === 'SECTION'
      ? `سكشن ${cleanVal}`
      : category === 'BOX'
      ? `كرتونة #${cleanVal}`
      : `خط إنتاج ${cleanVal}`;

  const displayLabel = customLabel.trim() || defaultLabel;

  const previewUrl = `${API_BASE}/api/qr/generate?code=${encodeURIComponent(finalCode)}&label=${encodeURIComponent(
    displayLabel
  )}`;
  const downloadUrl = `${previewUrl}&download=true`;

  const handleSaveToMap = async () => {
    setSaving(true);
    setSavedNotice(false);
    try {
      await api.createMarker({
        code: finalCode,
        category,
        label: displayLabel,
      });
      setSavedNotice(true);
      onMarkerSaved();
      setTimeout(() => setSavedNotice(false), 2500);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-sky-900/60 bg-white dark:bg-[#0d1b38] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between bg-[#1e3a8a] dark:bg-[#132957] px-5 py-3.5 text-white">
          <div className="flex items-center gap-2">
            <QrCode className="h-5 w-5 text-sky-300" />
            <h3 className="text-sm font-bold">إنشاء الأقسام والمواد بالـ QR Code</h3>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1 hover:bg-white/15 transition cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-3.5">
          <div>
            <label className="mb-1.5 block text-xs font-bold text-slate-600 dark:text-slate-300">
              النوع (سيُضاف تلقائياً للخريطة والشات)
            </label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: 'SECTION', label: 'سكشن مخزن', def: 'A' },
                { id: 'BOX', label: 'مادة / كرتونة', def: '5' },
                { id: 'LINE', label: 'خط إنتاج', def: '1' },
              ].map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setCategory(item.id as any);
                    setValue(item.def);
                    setCustomLabel('');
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

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
                {category === 'SECTION'
                  ? 'حرف/رقم السكشن'
                  : category === 'BOX'
                  ? 'رقم الكرتونة'
                  : 'رقم الخط'}
              </label>
              <input
                type="text"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                placeholder={category === 'SECTION' ? 'A' : '5'}
                className="w-full rounded-xl border border-slate-300 dark:border-sky-800 bg-slate-50 dark:bg-[#071126] px-3 py-2 text-sm font-mono-tech text-slate-900 dark:text-white focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
                {category === 'BOX' ? 'اسم المادة (اختياري)' : 'الاسم الظاهر (اختياري)'}
              </label>
              <input
                type="text"
                value={customLabel}
                onChange={(e) => setCustomLabel(e.target.value)}
                placeholder={defaultLabel}
                className="w-full rounded-xl border border-slate-300 dark:border-sky-800 bg-slate-50 dark:bg-[#071126] px-3 py-2 text-sm text-slate-900 dark:text-white focus:border-sky-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 dark:border-sky-800 bg-slate-50 dark:bg-[#071126] p-3">
            <img
              src={previewUrl}
              alt={finalCode}
              className="h-44 w-auto rounded-lg shadow-sm"
            />
            <span className="mt-2 font-mono-tech text-xs font-bold text-[#1e3a8a] dark:text-sky-300">
              {finalCode} • {displayLabel}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveToMap}
              className="flex items-center justify-center gap-1.5 rounded-xl bg-[#1e3a8a] hover:bg-[#1d4ed8] dark:bg-sky-600 dark:hover:bg-sky-500 py-2.5 text-xs font-bold text-white shadow-md transition disabled:opacity-50 cursor-pointer"
            >
              {savedNotice ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
              <span>{savedNotice ? 'تمت الإضافة!' : 'إضافة للخريطة والشات'}</span>
            </button>

            <a
              href={downloadUrl}
              download={`${finalCode}.png`}
              onClick={handleSaveToMap}
              className="flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 py-2.5 text-xs font-bold text-white shadow-md transition"
            >
              <Download className="h-4 w-4" />
              <span>حفظ وتحميل QR</span>
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
