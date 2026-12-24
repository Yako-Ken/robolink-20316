# RoboLink 20316 — Autonomous Warehouse Robot Control Platform

## النسخة الحالية

- [الموقع الشغّال](https://robolink-vision-site.vercel.app/) · [خريطة المشروع](https://github.com/Yako-Ken/robolink-20316/issues/1)
- **ارفع صورة للتحليل** لعرض الأشخاص والكراتين المكتشفة والصورة بعد رسم مربعات الكشف.
- **اطلب صورة من الروبوت** يتفعّل عند اتصال [برنامج الكاميرا](robot_agent/camera_share.py)، ويحتاج كود وصول. اختُبر المسار باستخدام كاميرا محاكاة.

| الجزء | مكانه في الريبو |
| --- | --- |
| واجهة الصور وترتيبا المحادثة | [واجهة RoboLink](frontend/src/prototype/) |
| تحليل الصور على Vercel باستخدام ONNX | [خادم التحليل](deploy/vercel-vision/) |
| اتصال كاميرا الروبوت على Cloudflare | [خدمة توصيل الكاميرا](deploy/camera-relay/) |

رفع الصور يعمل من السيرفر السحابي. أوزان YOLO ومفاتيح الوصول تُجهّز على بيئة النشر الخاصة، ولا يلزم وجودها لمراجعة الكود. الحد الأقصى للصورة في النسخة المنشورة 4 ميجابايت.

لتجربة الواجهة التجريبية محليًا، شغّل `npm install` ثم `npm run dev` داخل `frontend` وافتح `/robot-chat-prototype.html` على العنوان الذي يعرضه Vite.

لتوصيل الكاميرا الحقيقية، شغّل `python robot_agent/camera_share.py` على الجهاز المتصل بالكاميرا بعد تثبيت `opencv-python` و`websockets>=14`. اضبط `ROBOLINK_CAMERA_WS` إلى `wss://robolink-20316.pages.dev/ws/vision/robot` و`ROBOLINK_CAMERA_KEY` إلى كود الوصول الخاص. يمكن تحديد `ROBOT_CAMERA_INDEX` عند وجود أكثر من كاميرا.

## النظام السابق للمستودع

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
