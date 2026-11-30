from datetime import datetime, timezone
from sqlalchemy import Column, Integer, String, DateTime, Text, Float
from .database import Base

def utcnow():
    return datetime.now(timezone.utc)

class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    username = Column(String(64), unique=True, index=True, nullable=False)
    full_name = Column(String(120), nullable=False)
    role = Column(String(32), default="worker")  # worker | supervisor
    hashed_password = Column(String(256), nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow)

class Mission(Base):
    __tablename__ = "missions"

    id = Column(Integer, primary_key=True, index=True)
    section = Column(String(16), nullable=False)
    box_name = Column(String(64), default="صندوق")
    box_id = Column(String(32), nullable=False)
    destination = Column(String(64), nullable=False)
    status = Column(String(32), default="QUEUED", index=True)
    failure_reason = Column(String(255), nullable=True)
    requested_by = Column(String(64), default="operator")
    created_at = Column(DateTime(timezone=True), default=utcnow)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)

class Hazard(Base):
    __tablename__ = "hazards"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String(120), default="جسم غريب / عائق على الأرض")
    location = Column(String(120), default="ممر المخزن")
    image_url = Column(String(255), nullable=False)
    status = Column(String(32), default="NEW", index=True)  # NEW | RESOLVED
    created_at = Column(DateTime(timezone=True), default=utcnow)
    resolved_at = Column(DateTime(timezone=True), nullable=True)

class ChatMessage(Base):
    __tablename__ = "chat_messages"

    id = Column(Integer, primary_key=True, index=True)
    sender = Column(String(16), nullable=False)  # bot | user
    text = Column(Text, nullable=False)
    card_type = Column(String(32), nullable=True)  # status | hazard | mission_progress
    card_data_json = Column(Text, nullable=True)
    quick_replies_json = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)

class ChatSessionState(Base):
    __tablename__ = "chat_session_states"

    id = Column(Integer, primary_key=True, index=True)
    session_key = Column(String(64), unique=True, index=True, default="default")
    step = Column(String(32), default="IDLE")
    draft_section = Column(String(16), nullable=True)
    draft_box_name = Column(String(64), nullable=True)
    draft_box_id = Column(String(32), nullable=True)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class WarehouseMarker(Base):
    __tablename__ = "warehouse_markers"

    id = Column(Integer, primary_key=True, index=True)
    code = Column(String(64), unique=True, index=True, nullable=False)
    category = Column(String(16), nullable=False)  # SECTION | LINE | BOX
    label = Column(String(120), nullable=False)
    x = Column(Float, default=50.0)
    y = Column(Float, default=50.0)
    created_at = Column(DateTime(timezone=True), default=utcnow)
