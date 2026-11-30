from typing import List
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import WarehouseMarker
from ..schemas import MarkerCreate, MarkerOut, MarkerUpdate
from ..services.robot_manager import robot_manager

router = APIRouter(prefix="/api/markers", tags=["Warehouse Markers"])


@router.get("", response_model=List[MarkerOut])
def list_markers(db: Session = Depends(get_db)):
    return db.query(WarehouseMarker).order_by(WarehouseMarker.id.asc()).all()


@router.post("", response_model=MarkerOut)
async def create_marker(data: MarkerCreate, db: Session = Depends(get_db)):
    clean_code = data.code.strip().upper()
    existing = db.query(WarehouseMarker).filter(WarehouseMarker.code == clean_code).first()
    if existing:
        existing.label = data.label.strip()
        existing.category = data.category
        db.commit()
        db.refresh(existing)
        await robot_manager.broadcast_to_clients("markers_updated", {})
        return existing

    count = db.query(WarehouseMarker).filter(WarehouseMarker.category == data.category).count()
    default_x = data.x if data.x is not None else min(85.0, 20.0 + (count % 4) * 20.0)
    default_y = data.y if data.y is not None else (22.0 if data.category == "SECTION" else 76.0 if data.category == "LINE" else 48.0)

    marker = WarehouseMarker(
        code=clean_code,
        category=data.category,
        label=data.label.strip(),
        x=default_x,
        y=default_y,
    )
    db.add(marker)
    db.commit()
    db.refresh(marker)
    await robot_manager.broadcast_to_clients("markers_updated", {})
    return marker


@router.patch("/{marker_id}", response_model=MarkerOut)
async def update_marker(marker_id: int, data: MarkerUpdate, db: Session = Depends(get_db)):
    marker = db.query(WarehouseMarker).filter(WarehouseMarker.id == marker_id).first()
    if not marker:
        raise HTTPException(status_code=404, detail="العنصر غير موجود")
    marker.x = max(6.0, min(94.0, data.x))
    marker.y = max(10.0, min(90.0, data.y))
    if data.label:
        marker.label = data.label.strip()
    db.commit()
    db.refresh(marker)
    await robot_manager.broadcast_to_clients("markers_updated", {})
    return marker


@router.delete("/{marker_id}")
async def delete_marker(marker_id: int, db: Session = Depends(get_db)):
    marker = db.query(WarehouseMarker).filter(WarehouseMarker.id == marker_id).first()
    if not marker:
        raise HTTPException(status_code=404, detail="العنصر غير موجود")
    db.delete(marker)
    db.commit()
    await robot_manager.broadcast_to_clients("markers_updated", {})
    return {"ok": True}
