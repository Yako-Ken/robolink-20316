import json
import time
from typing import Any, List, Optional
from fastapi import WebSocket
from sqlalchemy.orm import Session

from ..config import HEARTBEAT_TIMEOUT_SECONDS, MIN_SAFE_BATTERY_PERCENT
from ..models import ChatMessage, Mission, utcnow


def serialize_chat_message(msg: ChatMessage) -> dict[str, Any]:
    return {
        "id": msg.id,
        "sender": msg.sender,
        "text": msg.text,
        "card_type": msg.card_type,
        "card_data": json.loads(msg.card_data_json) if msg.card_data_json else None,
        "quick_replies": json.loads(msg.quick_replies_json) if msg.quick_replies_json else [],
        "created_at": msg.created_at.isoformat() if msg.created_at else utcnow().isoformat(),
    }


class RobotManager:
    """Manages robot WebSocket connection, FSM state, heartbeat, task queue, and client broadcasts."""

    def __init__(self):
        self.robot_ws: Optional[WebSocket] = None
        self.client_connections: List[WebSocket] = []

        self.connected: bool = False
        self.state: str = "OFFLINE"
        self.battery: int = 92
        self.x: float = 10.0
        self.y: float = 85.0
        self.current_zone: str = "Docking Station"
        self.active_mission_id: Optional[int] = None
        self.e_stop_active: bool = False
        self.last_heartbeat: Optional[float] = None
        self.speed: int = 60

    def get_telemetry(self, db: Optional[Session] = None) -> dict[str, Any]:
        queued_count = 0
        if db is not None:
            queued_count = db.query(Mission).filter(Mission.status == "QUEUED").count()

        age = None
        if self.last_heartbeat is not None:
            age = round(time.time() - self.last_heartbeat, 2)

        return {
            "connected": self.connected,
            "state": self.state,
            "battery": self.battery,
            "x": self.x,
            "y": self.y,
            "current_zone": self.current_zone,
            "active_mission_id": self.active_mission_id,
            "queued_count": queued_count,
            "e_stop_active": self.e_stop_active,
            "speed": self.speed,
            "last_heartbeat_age_sec": age,
        }

    async def broadcast_to_clients(self, event_type: str, payload: dict[str, Any]):
        message = json.dumps({"event": event_type, "data": payload})
        dead: List[WebSocket] = []
        for ws in self.client_connections:
            try:
                await ws.send_text(message)
            except Exception:
                dead.append(ws)
        for ws in dead:
            if ws in self.client_connections:
                self.client_connections.remove(ws)

    async def send_to_robot(self, payload: dict[str, Any]) -> bool:
        if self.robot_ws is None or not self.connected:
            return False
        try:
            await self.robot_ws.send_text(json.dumps(payload))
            return True
        except Exception:
            return False

    async def push_bot_chat(
        self,
        db: Session,
        text: str,
        card_type: Optional[str] = None,
        card_data: Optional[dict[str, Any]] = None,
        quick_replies: Optional[List[dict[str, Any]]] = None,
    ) -> ChatMessage:
        msg = ChatMessage(
            sender="bot",
            text=text,
            card_type=card_type,
            card_data_json=json.dumps(card_data) if card_data else None,
            quick_replies_json=json.dumps(quick_replies) if quick_replies else None,
        )
        db.add(msg)
        db.commit()
        db.refresh(msg)
        await self.broadcast_to_clients("chat_message", serialize_chat_message(msg))
        return msg

    async def handle_robot_connected(self, ws: WebSocket, db: Session):
        self.robot_ws = ws
        self.connected = True
        self.last_heartbeat = time.time()
        if not self.e_stop_active:
            self.state = "IDLE"
        await self.broadcast_to_clients("telemetry", self.get_telemetry(db))
        await self.push_bot_chat(
            db,
            "🟢 تم اتصال الروبوت بالمنصة بنجاح وهو الآن في وضع الاستعداد (IDLE).",
        )
        await self.try_dispatch_next(db)

    async def handle_robot_disconnected(self, db: Session, reason: str = "انقطع الاتصال بالروبوت"):
        was_connected = self.connected
        self.robot_ws = None
        self.connected = False
        self.state = "OFFLINE"
        await self.broadcast_to_clients("telemetry", self.get_telemetry(db))
        if was_connected:
            await self.push_bot_chat(
                db,
                f"🔴 تنبيه أمان: {reason}! توقفت حركة الروبوت تلقائياً لحماية الموقع.",
            )

    async def check_heartbeat_timeout(self, db: Session):
        if self.connected and self.last_heartbeat is not None:
            if (time.time() - self.last_heartbeat) > HEARTBEAT_TIMEOUT_SECONDS:
                await self.handle_robot_disconnected(
                    db,
                    reason="انقطع اتصال الواي فاي (Heartbeat Timeout > 4s)",
                )

    async def dispatch_mission(self, db: Session, mission: Mission) -> tuple[bool, str]:
        if self.e_stop_active:
            mission.status = "QUEUED"
            db.commit()
            return False, "🛑 الروبوت متوقف حالياً بسبب زر الطوارئ (E-STOP). تم وضع المهمة في الطابور."

        if not self.connected:
            mission.status = "QUEUED"
            db.commit()
            return False, "🔴 الروبوت غير متصل حالياً (OFFLINE). تم حفظ المهمة في الطابور وستبدأ فور الاتصال."

        if self.battery < MIN_SAFE_BATTERY_PERCENT:
            mission.status = "FAILED"
            mission.failure_reason = f"LOW_BATTERY ({self.battery}%)"
            db.commit()
            return False, f"🪫 تم رفض المهمة: بطارية الروبوت منخفضة ({self.battery}%) وأقل من الحد الآمن ({MIN_SAFE_BATTERY_PERCENT}%)."

        if self.active_mission_id is not None or self.state not in ("IDLE",):
            mission.status = "QUEUED"
            db.commit()
            queued_cnt = db.query(Mission).filter(Mission.status == "QUEUED").count()
            return False, f"⏳ الروبوت مشغول حالياً بمهمة أخرى. تم إدراج طلبك في طابور الانتظار (الترتيب #{queued_cnt})."

        # Start mission immediately
        self.active_mission_id = mission.id
        self.state = "MOVING_TO_PICKUP"
        mission.status = "MOVING_TO_PICKUP"
        db.commit()
        db.refresh(mission)

        sent = await self.send_to_robot(
            {
                "type": "FETCH_BOX",
                "mission_id": mission.id,
                "section": mission.section,
                "box_name": mission.box_name,
                "box_id": mission.box_id,
                "destination": mission.destination,
            }
        )
        if not sent:
            mission.status = "QUEUED"
            self.active_mission_id = None
            self.state = "OFFLINE"
            self.connected = False
            db.commit()
            return False, "🔴 تعذر إرسال الأمر للروبوت لعدم استقرار الاتصال. تم حفظ المهمة في الطابور."

        await self.broadcast_to_clients("telemetry", self.get_telemetry(db))
        await self.broadcast_to_clients("mission_update", self._mission_dict(mission))
        return True, f"🚀 تم إطلاق المهمة #{mission.id}: الروبوت يتحرك الآن إلى سكشن {mission.section} لجلب صندوق ({mission.box_name} #{mission.box_id}) إلى {mission.destination}."

    async def try_dispatch_next(self, db: Session):
        if not self.connected or self.e_stop_active or self.state != "IDLE" or self.active_mission_id is not None:
            return
        next_mission = (
            db.query(Mission)
            .filter(Mission.status == "QUEUED")
            .order_by(Mission.id.asc())
            .first()
        )
        if next_mission:
            ok, msg = await self.dispatch_mission(db, next_mission)
            if ok:
                await self.push_bot_chat(
                    db,
                    msg,
                    card_type="mission_progress",
                    card_data=self._mission_dict(next_mission),
                )

    async def trigger_estop(self, db: Session):
        self.e_stop_active = True
        self.state = "EMERGENCY_STOPPED"
        if self.active_mission_id:
            mission = db.query(Mission).filter(Mission.id == self.active_mission_id).first()
            if mission:
                mission.status = "E_STOPPED"
                mission.failure_reason = "تم تفعيل زر إيقاف الطوارئ"
                db.commit()
                await self.broadcast_to_clients("mission_update", self._mission_dict(mission))
            self.active_mission_id = None

        await self.send_to_robot({"type": "E_STOP"})
        await self.broadcast_to_clients("telemetry", self.get_telemetry(db))
        await self.push_bot_chat(
            db,
            "🛑 تم تفعيل إيقاف الطوارئ (E-STOP)! توقفت محركات الروبوت فوراً.",
            quick_replies=[
                {"label": "🔄 إعادة تشغيل الروبوت (Resume)", "value": "RESUME_ESTOP", "variant": "success"}
            ],
        )

    async def reset_estop(self, db: Session):
        self.e_stop_active = False
        self.state = "IDLE" if self.connected else "OFFLINE"
        await self.send_to_robot({"type": "RESET_ESTOP"})
        await self.broadcast_to_clients("telemetry", self.get_telemetry(db))
        await self.push_bot_chat(
            db,
            "✅ تم إلغاء وضع الطوارئ. الروبوت جاهز لاستقبال المهام الآن.",
        )
        await self.try_dispatch_next(db)

    def _mission_dict(self, m: Mission) -> dict[str, Any]:
        return {
            "id": m.id,
            "section": m.section,
            "box_name": m.box_name,
            "box_id": m.box_id,
            "destination": m.destination,
            "status": m.status,
            "failure_reason": m.failure_reason,
            "requested_by": m.requested_by,
            "created_at": m.created_at.isoformat() if m.created_at else None,
        }


robot_manager = RobotManager()
