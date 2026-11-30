import asyncio
import json
from pathlib import Path
import cv2
import httpx
import websockets

SERVER_HTTP = "http://localhost:8000"
SERVER_WS = "ws://localhost:8000/ws/robot"
CAPTURE_PATH = Path(__file__).resolve().parent / "last_capture.jpg"
QR_DIR = Path(__file__).resolve().parent / "qr_labels"

ZONE_MAP = {
    "SECTION_A": ("Section A", 22.0, 22.0),
    "SECTION_B": ("Section B", 50.0, 22.0),
    "SECTION_C": ("Section C", 78.0, 22.0),
    "SECTION_D": ("Section D", 78.0, 52.0),
    "LINE_1": ("خط الإنتاج 1", 28.0, 82.0),
    "LINE_2": ("خط الإنتاج 2", 72.0, 82.0),
}


class QRCameraRobot:
    def __init__(self):
        self.state = "IDLE"
        self.battery = 95
        self.x = 10.0
        self.y = 85.0
        self.zone = "Docking Station"
        self.active_mission = None
        self.e_stop = False
        self.blocked = False
        self.running = True
        self.ws = None
        self.last_qr_seen = ""

    async def send(self, payload: dict):
        if self.ws:
            try:
                await self.ws.send(json.dumps(payload))
            except Exception:
                pass

    async def handle_qr_code(self, code: str):
        code = code.strip().upper()
        if not code or code == self.last_qr_seen:
            return
        self.last_qr_seen = code
        print(f"📷 [QR DETECTED] {code}")

        # 1. Update location if it's a zone marker
        if code in ZONE_MAP:
            z_name, zx, zy = ZONE_MAP[code]
            self.zone = z_name
            self.x = zx
            self.y = zy
            await self.send({
                "type": "HEARTBEAT",
                "battery": self.battery,
                "x": self.x,
                "y": self.y,
                "zone": self.zone,
                "state": self.state,
            })

        # 2. Advance active mission if matching
        if not self.active_mission or self.e_stop or self.blocked:
            return

        m_id = self.active_mission["mission_id"]
        target_sec = f"SECTION_{self.active_mission['section'].upper()}"
        target_box = f"BOX_{self.active_mission['box_id']}"
        dest = self.active_mission["destination"]
        target_line = "LINE_1" if "1" in dest else "LINE_2"

        if self.state == "MOVING_TO_PICKUP" and code == target_sec:
            self.state = "SCANNING_BOX"
            await self.send({"type": "MISSION_STATUS", "mission_id": m_id, "status": "SCANNING_BOX"})
            print(f"🔍 Reached {target_sec}! Now show QR '{target_box}' to verify box...")

        elif self.state == "SCANNING_BOX" and code == target_box:
            self.state = "WAITING_FOR_LOAD"
            await self.send({"type": "MISSION_STATUS", "mission_id": m_id, "status": "WAITING_FOR_LOAD"})
            print(f"✅ Verified {target_box}! Confirm loading on website...")

        elif self.state == "MOVING_TO_DELIVERY" and code == target_line:
            await self.send({"type": "MISSION_STATUS", "mission_id": m_id, "status": "DELIVERED"})
            print(f"🎉 Delivered to {dest}!")
            self.active_mission = None
            self.state = "IDLE"

    async def upload_webcam_hazard(self, frame):
        cv2.imwrite(str(CAPTURE_PATH), frame)
        print("🚨 Capturing webcam frame & uploading as Obstacle/Hazard...")
        async with httpx.AsyncClient() as client:
            with open(CAPTURE_PATH, "rb") as f:
                resp = await client.post(
                    f"{SERVER_HTTP}/api/hazards/upload",
                    data={
                        "title": "عائق مرصود بكاميرا الروبوت",
                        "location": f"بالقرب من {self.zone}",
                    },
                    files={"file": ("webcam_hazard.jpg", f, "image/jpeg")},
                )
                print(f"📸 Uploaded -> HTTP {resp.status_code}")

    async def camera_loop(self):
        cap = cv2.VideoCapture(0)
        if not cap.isOpened():
            print("⚠️ No webcam detected on index 0. Connect a camera or use mock_robot.py instead.")
            return

        detector = cv2.QRCodeDetector()
        print("📷 Webcam active! Point a QR code at the camera. Press [SPACE] to report obstacle, [Q] to quit.")

        while self.running:
            ok, frame = cap.read()
            if not ok:
                await asyncio.sleep(0.1)
                continue

            data, bbox, _ = detector.detectAndDecode(frame)
            if data:
                if bbox is not None:
                    pts = bbox.astype(int).reshape(-1, 2)
                    for i in range(len(pts)):
                        cv2.line(frame, tuple(pts[i]), tuple(pts[(i + 1) % len(pts)]), (16, 185, 129), 3)
                cv2.putText(frame, f"QR: {data}", (20, 40), cv2.FONT_HERSHEY_SIMPLEX, 1.0, (16, 185, 129), 2)
                await self.handle_qr_code(data)
            else:
                self.last_qr_seen = ""

            cv2.putText(frame, f"STATE: {self.state} | ZONE: {self.zone}", (20, frame.shape[0] - 42),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.65, (56, 189, 248), 2)
            cv2.putText(frame, "[1] SECTION_A  [2] BOX_5  [3] LINE_1  [SPACE] Hazard Photo  [Q] Quit",
                        (20, frame.shape[0] - 14), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (226, 232, 240), 1)
            cv2.imshow("RoboLink 20316 - Robot QR Camera", frame)

            key = cv2.waitKey(1) & 0xFF
            if key == ord(" "):
                await self.upload_webcam_hazard(frame)
            elif key in (ord("1"), ord("2"), ord("3")):
                file_map = {ord("1"): "SECTION_A.png", ord("2"): "BOX_5.png", ord("3"): "LINE_1.png"}
                qr_img = cv2.imread(str(QR_DIR / file_map[key]))
                if qr_img is not None:
                    decoded, _, _ = detector.detectAndDecode(qr_img)
                    if decoded:
                        await self.handle_qr_code(decoded)
            elif key == ord("q"):
                self.running = False
                if self.ws:
                    await self.ws.close()
                break

            await asyncio.sleep(0.03)

        cap.release()
        cv2.destroyAllWindows()

    async def heartbeat_loop(self):
        while self.running:
            await self.send({
                "type": "HEARTBEAT",
                "battery": self.battery,
                "x": self.x,
                "y": self.y,
                "zone": self.zone,
                "state": self.state,
            })
            await asyncio.sleep(1.0)

    async def run(self):
        while self.running:
            try:
                async with websockets.connect(SERVER_WS) as ws:
                    self.ws = ws
                    print("✅ QR Camera Robot connected to RoboLink Backend!")
                    hb = asyncio.create_task(self.heartbeat_loop())
                    cam = asyncio.create_task(self.camera_loop())
                    try:
                        async for raw in ws:
                            msg = json.loads(raw)
                            mtype = msg.get("type")
                            if mtype == "FETCH_BOX":
                                self.active_mission = msg
                                self.e_stop = False
                                self.state = "MOVING_TO_PICKUP"
                                print(f"📦 New Mission #{msg['mission_id']}: Go to SECTION_{msg['section']} -> BOX_{msg['box_id']}")
                            elif mtype == "LOAD_CONFIRMED":
                                self.state = "MOVING_TO_DELIVERY"
                                print("🚚 Load confirmed! Show destination QR (LINE_1 or LINE_2)...")
                            elif mtype == "HAZARD_RESOLVED":
                                self.blocked = False
                                print("▶️ Hazard resolved!")
                            elif mtype == "E_STOP":
                                self.e_stop = True
                                self.state = "EMERGENCY_STOPPED"
                                self.active_mission = None
                            elif mtype == "RESET_ESTOP":
                                self.e_stop = False
                                self.state = "IDLE"
                    finally:
                        hb.cancel()
                        cam.cancel()
            except Exception as e:
                if not self.running:
                    break
                print(f"🔄 Connection lost ({e}). Reconnecting in 2s...")
                await asyncio.sleep(2.0)


if __name__ == "__main__":
    try:
        asyncio.run(QRCameraRobot().run())
    except KeyboardInterrupt:
        pass
