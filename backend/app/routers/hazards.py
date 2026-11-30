from pathlib import Path
import random
import shutil
import uuid
from typing import List
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from sqlalchemy.orm import Session

from ..config import BASE_DIR, UPLOAD_DIR
from ..database import get_db
from ..models import Hazard, utcnow
from ..schemas import HazardOut
from ..services.robot_manager import robot_manager
from ..services.storage import save_hazard_image

router = APIRouter(prefix="/api/hazards", tags=["Hazards & Lost Items"])


@router.get("", response_model=List[HazardOut])
def list_hazards(db: Session = Depends(get_db)):
    return db.query(Hazard).order_by(Hazard.id.desc()).limit(50).all()


@router.post("/upload", response_model=HazardOut)
async def upload_hazard(
    file: UploadFile = File(...),
    title: str = Form("جسم غريب / عائق على الأرض"),
    location: str = Form("ممر المخزن الرئيسي"),
    db: Session = Depends(get_db),
):
    image_url = await save_hazard_image(file)
    hazard = Hazard(
        title=title,
        location=location,
        image_url=image_url,
        status="NEW",
    )
    db.add(hazard)
    db.commit()
    db.refresh(hazard)

    hazard_payload = {
        "id": hazard.id,
        "title": hazard.title,
        "location": hazard.location,
        "image_url": hazard.image_url,
        "status": hazard.status,
        "created_at": hazard.created_at.isoformat() if hazard.created_at else None,
    }
    await robot_manager.broadcast_to_clients("hazard_new", hazard_payload)
    await robot_manager.push_bot_chat(
        db,
        f"🚨 تنبيه من الروبوت: {hazard.title} في ({hazard.location})! يرجى المراجعة والإزالة.",
        card_type="hazard",
        card_data=hazard_payload,
        quick_replies=[
            {"label": "🧹 تم إزالة العائق - استئناف", "value": f"RESOLVE_HAZARD:{hazard.id}", "variant": "success"}
        ],
    )
    return hazard


@router.post("/simulate", response_model=HazardOut)
async def simulate_hazard(db: Session = Depends(get_db)):
    """Simulate the robot detecting a foreign object, capturing a photo, and uploading it."""
    sample_dir = BASE_DIR.parent / "robot_simulator" / "sample_images"
    samples = list(sample_dir.glob("*.jpg"))
    if not samples:
        raise HTTPException(status_code=404, detail="لا توجد صور تجريبية للمحاكاة")

    chosen = random.choice(samples)
    filename = f"hazard_{uuid.uuid4().hex[:12]}.jpg"
    shutil.copy(chosen, UPLOAD_DIR / filename)
    image_url = f"/uploads/{filename}"

    hazard = Hazard(
        title="جسم غريب / عائق مرصود أثناء السير",
        location=f"بالقرب من {robot_manager.current_zone} ({robot_manager.x:.0f}, {robot_manager.y:.0f})",
        image_url=image_url,
        status="NEW",
    )
    db.add(hazard)
    db.commit()
    db.refresh(hazard)

    hazard_payload = {
        "id": hazard.id,
        "title": hazard.title,
        "location": hazard.location,
        "image_url": hazard.image_url,
        "status": hazard.status,
        "created_at": hazard.created_at.isoformat() if hazard.created_at else None,
    }
    await robot_manager.send_to_robot({"type": "OBSTACLE_TRIGGERED", "hazard_id": hazard.id})
    await robot_manager.broadcast_to_clients("hazard_new", hazard_payload)
    await robot_manager.push_bot_chat(
        db,
        f"🚨 تنبيه من الروبوت: التقطت الكاميرا صورة لـ ({hazard.title}) في {hazard.location}!",
        card_type="hazard",
        card_data=hazard_payload,
        quick_replies=[
            {"label": "🧹 تم إزالة العائق - استئناف", "value": f"RESOLVE_HAZARD:{hazard.id}", "variant": "success"}
        ],
    )
    return hazard


@router.post("/{hazard_id}/resolve", response_model=HazardOut)
async def resolve_hazard(hazard_id: int, db: Session = Depends(get_db)):
    hazard = db.query(Hazard).filter(Hazard.id == hazard_id).first()
    if not hazard:
        raise HTTPException(status_code=404, detail="البلاغ غير موجود")

    hazard.status = "RESOLVED"
    hazard.resolved_at = utcnow()
    db.commit()
    db.refresh(hazard)

    await robot_manager.send_to_robot({"type": "HAZARD_RESOLVED", "hazard_id": hazard.id})
    await robot_manager.broadcast_to_clients("hazard_update", {"id": hazard.id, "status": "RESOLVED"})
    await robot_manager.push_bot_chat(
        db,
        f"✅ تم تأكيد إزالة العائق #{hazard.id} ({hazard.location}). تم إرسال أمر الاستئناف للروبوت.",
    )
    return hazard
