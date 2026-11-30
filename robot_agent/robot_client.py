import asyncio
import json
import os
from pathlib import Path
import cv2
import httpx
import websockets

# Set ROBOLINK_SERVER_URL to your deployed server, e.g. https://robolink-20316-backend.onrender.com
SERVER_HTTP = os.getenv("ROBOLINK_SERVER_URL", "http://localhost:8000").rstrip("/")
SERVER_WS = SERVER_HTTP.replace("https://", "wss://").replace("http://", "ws://") + "/ws/robot"
CAPTURE_PATH = Path(__file__).resolve().parent / "last_capture.jpg"

ZONE_MAP = {
    "SECTION_A": ("Section A", 22.0, 22.0),
    "SECTION_B": ("Section B", 50.0, 22.0),
    "SECTION_C": ("Section C", 78.0, 22.0),
    "SECTION_D": ("Section D", 78.0, 52.0),
    "LINE_1": ("خط الإنتاج 1", 28.0, 82.0),
    "LINE_2": ("خط الإنتاج 2", 72.0, 82.0),
}


class RobotClient:
    """Production Python agent running on the physical robot (Raspberry Pi / Onboard PC)."""

    def __init__(self):
        self.state = "IDLE"
        self.battery = 100
        self.x = 10.0
        self.y = 85.0
        self.zone = "Docking Station"
        self.active_mission = None
        self.e_stop = False
        self.blocked = False
        self.running = True
        self.ws = None
        self.last_qr_seen = ""

    # ------------------------------------------------------------------
    # Hardware Hooks: Connect your Arduino Serial / Raspberry Pi GPIO here
    # ------------------------------------------------------------------
    def hardware_move_motors(self, direction: str, speed: int = 60):
        """Send movement command to motor driver / Arduino over Serial or GPIO."""
        # Example with pyserial:
        # ser.write(f"{direction}:{speed}\n".encode())
        print(f"[MOTOR] {direction} (speed={speed})")

    def hardware_stop_motors(self):
        """Immediately halt all robot motors."""
        self.hardware_move_motors("STOP", 0)

    # ------------------------------------------------------------------
    # Server Communication & Camera Vision
    # ------------------------------------------------------------------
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
        print(f"[QR DETECTED] {code}")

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

        if not self.active_mission or self.e_stop or self.blocked:
            return

        m_id = self.active_mission["mission_id"]
        target_sec = f"SECTION_{self.active_mission['section'].upper()}"
        target_box = f"BOX_{self.active_mission['box_id']}"
        dest = self.active_mission["destination"]
        target_line = "LINE_1" if "1" in dest else "LINE_2"

        if self.state == "MOVING_TO_PICKUP" and code == target_sec:
            self.hardware_stop_motors()
            self.state = "SCANNING_BOX"
            await self.send({"type": "MISSION_STATUS", "mission_id": m_id, "status": "SCANNING_BOX"})

        elif self.state == "SCANNING_BOX" and code == target_box:
            self.hardware_stop_motors()
            self.state = "WAITING_FOR_LOAD"
            await self.send({"type": "MISSION_STATUS", "mission_id": m_id, "status": "WAITING_FOR_LOAD"})

        elif self.state == "MOVING_TO_DELIVERY" and code == target_line:
            self.hardware_stop_motors()
            await self.send({"type": "MISSION_STATUS", "mission_id": m_id, "status": "DELIVERED"})
            self.active_mission = None
            self.state = "IDLE"

    async def report_obstacle_photo(self, frame, title: str = "جسم غريب / عائق على الأرض"):
        """Capture camera frame and upload to the web platform."""
        self.hardware_stop_motors()
        self.blocked = True
        self.state = "BLOCKED"
        await self.send({"type": "OBSTACLE_BLOCKED"})

        cv2.imwrite(str(CAPTURE_PATH), frame)
        async with httpx.AsyncClient(timeout=15.0) as client:
            with open(CAPTURE_PATH, "rb") as f:
                await client.post(
                    f"{SERVER_HTTP}/api/hazards/upload",
                    data={"title": title, "location": f"بالقرب من {self.zone}"},
                    files={"file": ("robot_capture.jpg", f, "image/jpeg")},
                )

    async def camera_loop(self):
        cap = cv2.VideoCapture(0)
        if not cap.isOpened():
            print("[WARNING] Camera index 0 not available.")
            return

        detector = cv2.QRCodeDetector()
        while self.running:
            ok, frame = cap.read()
            if not ok:
                await asyncio.sleep(0.1)
                continue

            data, _, _ = detector.detectAndDecode(frame)
            if data:
                await self.handle_qr_code(data)
            else:
                self.last_qr_seen = ""

            await asyncio.sleep(0.05)

        cap.release()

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
                print(f"Connecting to {SERVER_WS}...")
                async with websockets.connect(SERVER_WS) as ws:
                    self.ws = ws
                    print("Connected to RoboLink Server!")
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
                                self.hardware_move_motors("FORWARD")
                            elif mtype == "LOAD_CONFIRMED":
                                self.state = "MOVING_TO_DELIVERY"
                                self.hardware_move_motors("FORWARD")
                            elif mtype == "HAZARD_RESOLVED":
                                self.blocked = False
                                if not self.e_stop and self.active_mission:
                                    self.state = "MOVING_TO_PICKUP"
                                    self.hardware_move_motors("FORWARD")
                                else:
                                    self.state = "IDLE"
                            elif mtype == "E_STOP":
                                self.e_stop = True
                                self.state = "EMERGENCY_STOPPED"
                                self.active_mission = None
                                self.hardware_stop_motors()
                            elif mtype == "RESET_ESTOP":
                                self.e_stop = False
                                self.state = "IDLE"
                            elif mtype == "TELEOP":
                                if not self.e_stop:
                                    self.hardware_move_motors(msg.get("direction", "STOP"), msg.get("speed", 60))
                    finally:
                        hb.cancel()
                        cam.cancel()
            except Exception as e:
                if not self.running:
                    break
                self.hardware_stop_motors()
                print(f"Connection lost ({e}). Reconnecting in 2s...")
                await asyncio.sleep(2.0)


if __name__ == "__main__":
    try:
        asyncio.run(RobotClient().run())
    except KeyboardInterrupt:
        pass
