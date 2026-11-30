# RoboLink 20316 — Autonomous Warehouse Robot Control Platform

**STEM Menofia | Grade 12 | Semester 1 (2026/2027) | Group 20316**
**Team:** Reem Ehab, Mayar Amin, Nourseen Ahmed

---

## التشغيل السريع (Quick Start)

### 1. تشغيل السيرفر (Backend - FastAPI)
```powershell
cd A:\Alein-p\backend
py -m uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```
* واجهة الـ API التجريبية: http://localhost:8000/docs

### 2. تشغيل محاكي الروبوت التفاعلي (Robot Simulator)
افتح نافذة Terminal جديدة:
```powershell
cd A:\Alein-p\robot_simulator
py mock_robot.py
```
**أزرار اختبار الأعطال داخل المحاكي:**
- `o` : محاكاة رصد عائق على الأرض والتقاط صورة ورفعها للموقع
- `f` : محاكاة فشل مسح كود الكرتونة
- `b` / `r` : خفض البطارية لـ 12% / إعادة الشحن لـ 95%
- `d` : محاكاة انقطاع الواي فاي فجأة

### 3. تشغيل واجهة الموقع (Frontend - React + Vite)
افتح نافذة Terminal جديدة:
```powershell
cd A:\Alein-p\frontend
npm run dev
```
* افتح المتصفح على: http://localhost:5173
