from typing import List
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import Mission
from ..schemas import MissionCreate, MissionOut
from ..services.robot_manager import robot_manager

router = APIRouter(prefix="/api", tags=["Missions & Robot Control"])


class TeleopCommand(BaseModel):
    direction: str  # FORWARD | BACKWARD | LEFT | RIGHT | STOP
    speed: int = 60


@router.get("/missions", response_model=List[MissionOut])
def list_missions(db: Session = Depends(get_db)):
    return db.query(Mission).order_by(Mission.id.desc()).limit(50).all()


@router.post("/missions")
async def create_mission(data: MissionCreate, db: Session = Depends(get_db)):
    mission = Mission(
        section=data.section.upper(),
        box_name=data.box_name,
        box_id=data.box_id,
        destination=data.destination,
        requested_by=data.requested_by,
        status="QUEUED",
    )
    db.add(mission)
    db.commit()
    db.refresh(mission)
    ok, msg = await robot_manager.dispatch_mission(db, mission)
    return {"dispatched": ok, "message": msg, "mission": MissionOut.model_validate(mission)}


@router.post("/missions/{mission_id}/confirm-load")
async def confirm_load(mission_id: int, db: Session = Depends(get_db)):
    mission = db.query(Mission).filter(Mission.id == mission_id).first()
    if not mission:
        raise HTTPException(status_code=404, detail="المهمة غير موجودة")
    if mission.status != "WAITING_FOR_LOAD":
        raise HTTPException(status_code=400, detail="المهمة ليست في انتظار التحميل")

    mission.status = "MOVING_TO_DELIVERY"
    robot_manager.state = "MOVING_TO_DELIVERY"
    db.commit()
    await robot_manager.send_to_robot({"type": "LOAD_CONFIRMED", "mission_id": mission.id})
    await robot_manager.broadcast_to_clients("telemetry", robot_manager.get_telemetry(db))
    await robot_manager.broadcast_to_clients("mission_update", robot_manager._mission_dict(mission))
    await robot_manager.push_bot_chat(
        db,
        f"🚀 تم تأكيد تحميل كرتونة #{mission.box_id}. جاري التوصيل الآن إلى {mission.destination}...",
        card_type="mission_progress",
        card_data=robot_manager._mission_dict(mission),
    )
    return {"ok": True, "mission": MissionOut.model_validate(mission)}


@router.get("/robot/telemetry")
def get_telemetry(db: Session = Depends(get_db)):
    return robot_manager.get_telemetry(db)


@router.post("/robot/estop")
async def emergency_stop(db: Session = Depends(get_db)):
    await robot_manager.trigger_estop(db)
    return {"ok": True, "telemetry": robot_manager.get_telemetry(db)}


@router.post("/robot/reset-estop")
async def reset_estop(db: Session = Depends(get_db)):
    await robot_manager.reset_estop(db)
    return {"ok": True, "telemetry": robot_manager.get_telemetry(db)}


@router.post("/robot/teleop")
async def send_teleop(cmd: TeleopCommand, db: Session = Depends(get_db)):
    if robot_manager.e_stop_active:
        raise HTTPException(status_code=400, detail="الروبوت متوقف للطوارئ (E-STOP)")
    robot_manager.speed = cmd.speed
    sent = await robot_manager.send_to_robot(
        {"type": "TELEOP", "direction": cmd.direction, "speed": cmd.speed}
    )
    return {"sent": sent, "direction": cmd.direction, "speed": cmd.speed}
