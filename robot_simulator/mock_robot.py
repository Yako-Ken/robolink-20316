import asyncio
import json
import sys
from pathlib import Path
import httpx
import websockets

try:
    import msvcrt
except ImportError:
    msvcrt = None

SERVER_HTTP = "http://localhost:8000"
SERVER_WS = "ws://localhost:8000/ws/robot"
SAMPLE_DIR = Path(__file__).resolve().parent / "sample_images"

ZONE_COORDS = {
    "Docking Station": (10.0, 85.0),
    "A": (22.0, 22.0),
    "B": (50.0, 22.0),
    "C": (78.0, 22.0),
    "D": (78.0, 52.0),
    "خط الإنتاج 1": (28.0, 82.0),
    "Production Line 1": (28.0, 82.0),
    "خط الإنتاج 2": (72.0, 82.0),
    "Production Line 2": (72.0, 82.0),
}


class MockRobot:
    def __init__(self):
        self.state = "IDLE"
        self.battery = 92
        self.x = 10.0
        self.y = 85.0
        self.zone = "Docking Station"
        self.active_mission = None
        self.e_stop = False
        self.blocked = False
        self.load_confirmed = asyncio.Event()
        self.hazard_resolved = asyncio.Event()
        self.fail_next_scan = False
        self.pause_heartbeat = False
        self.running = True
        self.ws = None

    async def send(self, payload: dict):
        if self.ws:
            try:
                await self.ws.send(json.dumps(payload))
            except Exception:
                pass

    async def move_towards(self, target_x: float, target_y: float, target_zone: str, steps: int = 12):
        start_x, start_y = self.x, self.y
        for i in range(1, steps + 1):
            while self.blocked or self.e_stop:
                await asyncio.sleep(0.3)
                if not self.running or self.active_mission is None:
                    return False
            self.x = round(start_x + (target_x - start_x) * (i / steps), 1)
            self.y = round(start_y + (target_y - start_y) * (i / steps), 1)
            if i == steps:
                self.zone = target_zone
            await asyncio.sleep(0.35)
        return True

    async def execute_mission(self, mission: dict):
        self.active_mission = mission
        m_id = mission["mission_id"]
        sec = mission["section"]
        box_id = mission["box_id"]
        dest = mission["destination"]

        print(f"\n📦 [MISSION #{m_id}] Moving to Section {sec} for Box #{box_id} -> {dest}")
        self.state = "MOVING_TO_PICKUP"
        tx, ty = ZONE_COORDS.get(sec, (22.0, 22.0))
        if not await self.move_towards(tx, ty, f"Section {sec}"):
            return

        # Scanning Box
        self.state = "SCANNING_BOX"
        await self.send({"type": "MISSION_STATUS", "mission_id": m_id, "status": "SCANNING_BOX"})
        print(f"🔍 [MISSION #{m_id}] Scanning QR Code for Box #{box_id}...")
        await asyncio.sleep(1.8)

        if self.e_stop or self.active_mission is None:
            return

        if self.fail_next_scan:
            self.fail_next_scan = False
            print(f"❌ [MISSION #{m_id}] Simulated Scan Failure: Box #{box_id} not found!")
            await self.send({
                "type": "MISSION_STATUS",
                "mission_id": m_id,
                "status": "FAILED",
                "reason": f"فشل مسح الكود: الكرتونة #{box_id} غير موجودة في سكشن {sec}",
            })
            self.active_mission = None
            self.state = "IDLE"
            return

        # Waiting for worker to load box
        self.state = "WAITING_FOR_LOAD"
        self.load_confirmed.clear()
        await self.send({"type": "MISSION_STATUS", "mission_id": m_id, "status": "WAITING_FOR_LOAD"})
        print(f"⏳ [MISSION #{m_id}] Waiting for worker to confirm loading on the website...")
        await self.load_confirmed.wait()

        if self.e_stop or self.active_mission is None:
            return

        # Moving to delivery
        self.state = "MOVING_TO_DELIVERY"
        dx, dy = ZONE_COORDS.get(dest, (28.0, 82.0))
        print(f"🚚 [MISSION #{m_id}] Delivering Box #{box_id} to {dest}...")
        if not await self.move_towards(dx, dy, dest):
            return

        # Delivered!
        self.battery = max(10, self.battery - 4)
        await self.send({"type": "MISSION_STATUS", "mission_id": m_id, "status": "DELIVERED"})
        print(f"✅ [MISSION #{m_id}] Delivered successfully!")
        self.active_mission = None
        self.state = "IDLE"

    async def trigger_obstacle(self):
        if self.blocked:
            print("⚠️ Already blocked by an obstacle!")
            return
        self.blocked = True
        prev_state = self.state
        self.state = "BLOCKED"
        await self.send({"type": "OBSTACLE_BLOCKED"})

        sample_img = SAMPLE_DIR / "obstacle_cable.jpg"
        if not sample_img.exists():
            sample_img = next(SAMPLE_DIR.glob("*.jpg"), None)

        print("🚨 [FAULT INJECTED] Obstacle detected! Capturing & uploading photo...")
        if sample_img:
            async with httpx.AsyncClient() as client:
                with open(sample_img, "rb") as f:
                    resp = await client.post(
                        f"{SERVER_HTTP}/api/hazards/upload",
                        data={
                            "title": "جسم غريب / عائق في الممر",
                            "location": f"بالقرب من {self.zone} ({self.x}, {self.y})",
                        },
                        files={"file": (sample_img.name, f, "image/jpeg")},
                    )
                    print(f"📸 Uploaded hazard photo -> HTTP {resp.status_code}")

        self.hazard_resolved.clear()
        print("⏸️ Robot paused until worker clicks 'تم إزالة العائق' on the website...")
        await self.hazard_resolved.wait()
        self.blocked = False
        if not self.e_stop:
            self.state = prev_state
        print("▶️ Obstacle cleared! Robot resuming operation.")

    async def heartbeat_loop(self):
        while self.running:
            if not self.pause_heartbeat:
                await self.send({
                    "type": "HEARTBEAT",
                    "battery": self.battery,
                    "x": self.x,
                    "y": self.y,
                    "zone": self.zone,
                    "state": self.state,
                })
            await asyncio.sleep(1.0)

    async def keyboard_loop(self):
        print("\n" + "=" * 55)
        print("🤖 ROBOLINK 20316 — INTERACTIVE ROBOT SIMULATOR")
        print("=" * 55)
        print("  [o] Trigger Obstacle Detected + Upload Camera Photo")
        print("  [f] Fail Next Box QR Scan (Box Not Found)")
        print("  [b] Set Low Battery (12%)   |   [r] Recharge (95%)")
        print("  [d] Toggle Heartbeat Drop (Simulate Wi-Fi Disconnect)")
        print("  [q] Quit Simulator")
        print("=" * 55 + "\n")

        while self.running:
            if msvcrt and msvcrt.kbhit():
                ch = msvcrt.getch().decode(errors="ignore").lower()
                if ch == "o":
                    asyncio.create_task(self.trigger_obstacle())
                elif ch == "f":
                    self.fail_next_scan = True
                    print("⚠️ Next QR scan will FAIL (simulating missing box).")
                elif ch == "b":
                    self.battery = 12
                    print("🪫 Battery dropped to 12%!")
                elif ch == "r":
                    self.battery = 95
                    print("🔋 Battery recharged to 95%!")
                elif ch == "d":
                    self.pause_heartbeat = not self.pause_heartbeat
                    print(f"📡 Heartbeat {'PAUSED (Wi-Fi Drop!)' if self.pause_heartbeat else 'RESUMED'}")
                elif ch == "q":
                    self.running = False
                    if self.ws:
                        await self.ws.close()
                    break
            await asyncio.sleep(0.1)

    async def run(self):
        while self.running:
            try:
                print(f"🔌 Connecting to {SERVER_WS}...")
                async with websockets.connect(SERVER_WS) as ws:
                    self.ws = ws
                    print("✅ Connected to RoboLink Backend!")
                    hb_task = asyncio.create_task(self.heartbeat_loop())
                    kb_task = asyncio.create_task(self.keyboard_loop())

                    try:
                        async for raw in ws:
                            msg = json.loads(raw)
                            mtype = msg.get("type")
                            if mtype == "FETCH_BOX":
                                self.e_stop = False
                                asyncio.create_task(self.execute_mission(msg))
                            elif mtype == "LOAD_CONFIRMED":
                                self.load_confirmed.set()
                            elif mtype == "HAZARD_RESOLVED":
                                self.hazard_resolved.set()
                            elif mtype == "E_STOP":
                                self.e_stop = True
                                self.state = "EMERGENCY_STOPPED"
                                self.active_mission = None
                                self.load_confirmed.set()
                                self.hazard_resolved.set()
                                print("🛑 [E-STOP] Emergency stop received! Motors halted.")
                            elif mtype == "RESET_ESTOP":
                                self.e_stop = False
                                self.state = "IDLE"
                                print("✅ [RESET] E-STOP cleared. Ready for tasks.")
                            elif mtype == "TELEOP":
                                direction = msg.get("direction")
                                step = 3.0
                                if direction == "FORWARD":
                                    self.y = max(10.0, self.y - step)
                                elif direction == "BACKWARD":
                                    self.y = min(90.0, self.y + step)
                                elif direction == "LEFT":
                                    self.x = max(10.0, self.x - step)
                                elif direction == "RIGHT":
                                    self.x = min(90.0, self.x + step)
                                print(f"🎮 [TELEOP] {direction} -> ({self.x}, {self.y})")
                    finally:
                        hb_task.cancel()
                        kb_task.cancel()
            except Exception as e:
                if not self.running:
                    break
                print(f"🔄 Connection lost ({e}). Retrying in 3s...")
                await asyncio.sleep(3.0)


if __name__ == "__main__":
    robot = MockRobot()
    try:
        asyncio.run(robot.run())
    except KeyboardInterrupt:
        print("\nSimulator stopped.")
