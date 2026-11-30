import json
import time
from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from ..database import SessionLocal
from ..models import Mission
from ..services.robot_manager import robot_manager

router = APIRouter(tags=["WebSockets"])


@router.websocket("/ws/client")
async def client_websocket(websocket: WebSocket):
    await websocket.accept()
    robot_manager.client_connections.append(websocket)
    db = SessionLocal()
    try:
        # Send initial telemetry immediately
        await websocket.send_text(
            json.dumps({"event": "telemetry", "data": robot_manager.get_telemetry(db)})
        )
        while True:
            # Keep connection alive and handle optional ping from browser
            await websocket.receive_text()
    except WebSocketDisconnect:
        pass
    finally:
        if websocket in robot_manager.client_connections:
            robot_manager.client_connections.remove(websocket)
        db.close()


@router.websocket("/ws/robot")
async def robot_websocket(websocket: WebSocket):
    await websocket.accept()
    db = SessionLocal()
    await robot_manager.handle_robot_connected(websocket, db)
    try:
        while True:
            raw = await websocket.receive_text()
            msg = json.loads(raw)
            msg_type = msg.get("type")

            if msg_type == "HEARTBEAT":
                robot_manager.last_heartbeat = time.time()
                robot_manager.battery = int(msg.get("battery", robot_manager.battery))
                robot_manager.x = float(msg.get("x", robot_manager.x))
                robot_manager.y = float(msg.get("y", robot_manager.y))
                robot_manager.current_zone = str(msg.get("zone", robot_manager.current_zone))
                if not robot_manager.e_stop_active and msg.get("state"):
                    robot_manager.state = str(msg["state"])
                await robot_manager.broadcast_to_clients("telemetry", robot_manager.get_telemetry(db))

            elif msg_type == "MISSION_STATUS":
                mission_id = msg.get("mission_id")
                new_status = msg.get("status")
                reason = msg.get("reason")
                mission = db.query(Mission).filter(Mission.id == mission_id).first()
                if mission:
                    mission.status = new_status
                    if reason:
                        mission.failure_reason = reason
                    db.commit()
                    db.refresh(mission)

                    if not robot_manager.e_stop_active:
                        robot_manager.state = new_status

                    await robot_manager.broadcast_to_clients("mission_update", robot_manager._mission_dict(mission))
                    await robot_manager.broadcast_to_clients("telemetry", robot_manager.get_telemetry(db))

                    if new_status == "SCANNING_BOX":
                        await robot_manager.push_bot_chat(
                            db,
                            f"🔍 الروبوت وصل سكشن {mission.section} ويقوم الآن بمسح كود كرتونة #{mission.box_id}...",
                            card_type="mission_progress",
                            card_data=robot_manager._mission_dict(mission),
                        )
                    elif new_status == "WAITING_FOR_LOAD":
                        await robot_manager.push_bot_chat(
                            db,
                            f"✅ تم العثور على كرتونة #{mission.box_id}! يرجى وضع الكرتونة على الروبوت ثم الضغط على تأكيد:",
                            card_type="mission_progress",
                            card_data=robot_manager._mission_dict(mission),
                            quick_replies=[
                                {
                                    "label": "✅ تم وضع الكرتونة - تحرك للتسليم",
                                    "value": f"CONFIRM_LOAD:{mission.id}",
                                    "variant": "success",
                                }
                            ],
                        )
                    elif new_status == "DELIVERED":
                        robot_manager.active_mission_id = None
                        robot_manager.state = "IDLE"
                        await robot_manager.broadcast_to_clients("telemetry", robot_manager.get_telemetry(db))
                        await robot_manager.push_bot_chat(
                            db,
                            f"🎉 تم تسليم كرتونة #{mission.box_id} بنجاح في ({mission.destination})! الروبوت عاد لوضع الاستعداد.",
                            card_type="mission_progress",
                            card_data=robot_manager._mission_dict(mission),
                        )
                        await robot_manager.try_dispatch_next(db)
                    elif new_status == "FAILED":
                        robot_manager.active_mission_id = None
                        robot_manager.state = "IDLE"
                        await robot_manager.broadcast_to_clients("telemetry", robot_manager.get_telemetry(db))
                        await robot_manager.push_bot_chat(
                            db,
                            f"❌ فشلت المهمة #{mission.id}: {reason or 'تعذر إتمام المهمة'}",
                            card_type="mission_progress",
                            card_data=robot_manager._mission_dict(mission),
                        )
                        await robot_manager.try_dispatch_next(db)

            elif msg_type == "OBSTACLE_BLOCKED":
                if not robot_manager.e_stop_active:
                    robot_manager.state = "BLOCKED"
                await robot_manager.broadcast_to_clients("telemetry", robot_manager.get_telemetry(db))

            elif msg_type == "OBSTACLE_CLEARED":
                if not robot_manager.e_stop_active:
                    robot_manager.state = msg.get("resume_state", "IDLE")
                await robot_manager.broadcast_to_clients("telemetry", robot_manager.get_telemetry(db))
                await robot_manager.push_bot_chat(
                    db,
                    "🟢 العائق تحرك من المسار تلقائياً، الروبوت يستأنف حركته الآن.",
                )

    except WebSocketDisconnect:
        await robot_manager.handle_robot_disconnected(db, reason="أغلق الروبوت الاتصال")
    except Exception:
        await robot_manager.handle_robot_disconnected(db, reason="خطأ في اتصال الروبوت")
    finally:
        db.close()
