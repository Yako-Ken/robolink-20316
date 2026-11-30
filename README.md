# RoboLink 20316 — Autonomous Warehouse Robot Control Platform

**STEM Menofia | Grade 12 | Semester 1 (2026/2027) | Group 20316**
**Team:** Reem Ehab, Mayar Amin, Nourseen Ahmed

---

## مكونات المشروع (Project Structure)

* **`backend/`**: سيرفر **FastAPI + WebSockets + SQLite** لإدارة الشات الهجين، المهام، وحفظ صور العوائق.
* **`frontend/`**: واجهة الويب (**React + TypeScript + Tailwind CSS**) للتحكم بالروبوت عبر الشات، الخريطة الحية، ومنشئ الـ QR.
* **`robot_agent/`**: كود البايثون الذي يعمل على كمبيوتر الروبوت الحقيقي (**Raspberry Pi / Onboard PC**) لقراءة الـ QR بالكاميرا، تحريك المواتير، ورفع صور العوائق.

---

## التشغيل (Running the System)

### 1. السيرفر (Backend)
```powershell
cd backend
pip install -r requirements.txt
uvicorn app.main:app --host 0.0.0.0 --port 8000
```

### 2. الواجهة (Frontend)
```powershell
cd frontend
npm install
npm run dev
```

### 3. كود الروبوت الحقيقي (`robot_agent/`)
على كمبيوتر الروبوت (Raspberry Pi أو اللابتوب المتصل بالمواتير والكاميرا):
```powershell
cd robot_agent
pip install -r requirements.txt
# اضبط رابط السيرفر العام إذا كان مرفوعاً على Render/Cloud:
$env:ROBOLINK_SERVER_URL="https://your-backend.onrender.com"
python robot_client.py
```
