import { useState } from 'react';
import { Bot, Moon, ShieldCheck, Sun, UserPlus, LogIn } from 'lucide-react';
import { api } from '../api/client';
import type { User } from '../types';

interface AuthPageProps {
  darkMode: boolean;
  onToggleTheme: () => void;
  onSuccess: (user: User, token: string) => void;
}

export function AuthPage({ darkMode, onToggleTheme, onSuccess }: AuthPageProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('worker');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res: any =
        mode === 'login'
          ? await api.login({ username, password })
          : await api.register({ username, full_name: fullName, password, role });
      onSuccess(res.user, res.access_token);
    } catch (err: any) {
      setError(err.message || 'تعذر تسجيل الدخول');
    } finally {
      setLoading(false);
    }
  };

  const handleDemoLogin = async () => {
    setError('');
    setLoading(true);
    try {
      let res: any;
      try {
        res = await api.login({ username: 'operator', password: '123' });
      } catch {
        res = await api.register({
          username: 'operator',
          full_name: 'مشغل خط الإنتاج (Demo)',
          password: '123',
          role: 'worker',
        });
      }
      onSuccess(res.user, res.access_token);
    } catch (err: any) {
      setError(err.message || 'تأكد من تشغيل السيرفر على المنفذ 8000');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className={`min-h-screen flex flex-col items-center justify-center p-4 ${
        darkMode ? 'circuit-bg-dark text-white' : 'circuit-bg-light text-slate-900'
      }`}
    >
      <button
        onClick={onToggleTheme}
        className="fixed top-4 left-4 flex h-10 w-10 items-center justify-center rounded-xl border border-slate-300 dark:border-sky-800 bg-white dark:bg-[#0d1b38] shadow-sm cursor-pointer"
        title="تبديل المظهر"
      >
        {darkMode ? <Sun className="h-5 w-5 text-amber-400" /> : <Moon className="h-5 w-5 text-[#1e3a8a]" />}
      </button>

      <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-sky-900/60 bg-white dark:bg-[#0d1b38] shadow-xl overflow-hidden">
        {/* Top Banner matching STEM Menofia Group 20316 Poster */}
        <div className="bg-[#172e5c] dark:bg-[#09152e] px-6 py-6 text-center text-white border-b border-sky-400/20">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-sky-500/20 border border-sky-400/40">
            <Bot className="h-8 w-8 text-sky-300" />
          </div>
          <h1 className="text-xl font-extrabold">RoboLink 20316</h1>
          <p className="mt-1 text-xs text-sky-200">
            STEM Menofia • Grade 12 • Semester 1 (2026/2027)
          </p>
          <p className="mt-1 text-[11px] text-sky-300/90 font-semibold">
            Reem Ehab • Mayar Amin • Nourseen Ahmed
          </p>
        </div>

        <div className="p-6 space-y-5">
          {/* Tabs */}
          <div className="grid grid-cols-2 rounded-xl bg-slate-100 dark:bg-[#071126] p-1">
            <button
              type="button"
              onClick={() => setMode('login')}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition cursor-pointer ${
                mode === 'login'
                  ? 'bg-white dark:bg-[#1e3a8a] text-[#1e3a8a] dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <LogIn className="h-3.5 w-3.5" />
              تسجيل الدخول
            </button>
            <button
              type="button"
              onClick={() => setMode('register')}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition cursor-pointer ${
                mode === 'register'
                  ? 'bg-white dark:bg-[#1e3a8a] text-[#1e3a8a] dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <UserPlus className="h-3.5 w-3.5" />
              إنشاء حساب
            </button>
          </div>

          {error && (
            <div className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-xs font-bold text-rose-600 dark:text-rose-300">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
                اسم المستخدم
              </label>
              <input
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="مثال: ahmed_line1"
                className="w-full rounded-xl border border-slate-300 dark:border-sky-800 bg-slate-50 dark:bg-[#071126] px-3.5 py-2 text-sm focus:border-sky-500 focus:outline-none"
              />
            </div>

            {mode === 'register' && (
              <>
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
                    الاسم بالكامل
                  </label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="مثال: ريم إيهاب"
                    className="w-full rounded-xl border border-slate-300 dark:border-sky-800 bg-slate-50 dark:bg-[#071126] px-3.5 py-2 text-sm focus:border-sky-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
                    الدور الوظيفي
                  </label>
                  <select
                    value={role}
                    onChange={(e) => setRole(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-sky-800 bg-slate-50 dark:bg-[#071126] px-3.5 py-2 text-sm focus:border-sky-500 focus:outline-none"
                  >
                    <option value="worker">عامل خط إنتاج (Operator)</option>
                    <option value="supervisor">مشرف مخزن (Supervisor)</option>
                  </select>
                </div>
              </>
            )}

            <div>
              <label className="mb-1 block text-xs font-bold text-slate-600 dark:text-slate-300">
                كلمة المرور
              </label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••"
                className="w-full rounded-xl border border-slate-300 dark:border-sky-800 bg-slate-50 dark:bg-[#071126] px-3.5 py-2 text-sm focus:border-sky-500 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-xl bg-[#1e3a8a] hover:bg-[#1d4ed8] dark:bg-sky-600 dark:hover:bg-sky-500 py-2.5 text-sm font-bold text-white shadow-md transition disabled:opacity-50 cursor-pointer"
            >
              {loading ? 'جاري التحميل...' : mode === 'login' ? 'دخول للمنصة' : 'إنشاء الحساب والدخول'}
            </button>
          </form>

          <div className="relative flex items-center py-1">
            <div className="flex-grow border-t border-slate-200 dark:border-slate-700" />
            <span className="mx-3 text-[11px] font-semibold text-slate-400">أو للتجربة السريعة</span>
            <div className="flex-grow border-t border-slate-200 dark:border-slate-700" />
          </div>

          <button
            type="button"
            onClick={handleDemoLogin}
            disabled={loading}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-sky-300 dark:border-sky-700 bg-sky-50 dark:bg-sky-950/40 hover:bg-sky-100 dark:hover:bg-sky-900/50 py-2.5 text-xs font-bold text-[#1e3a8a] dark:text-sky-300 transition cursor-pointer"
          >
            <ShieldCheck className="h-4 w-4" />
            دخول سريع كـ Demo Operator
          </button>
        </div>
      </div>
    </div>
  );
}
