from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import ChatMessage
from ..schemas import ChatMessageIn
from ..services.chat_engine import (
    MAIN_MENU_REPLIES,
    ensure_welcome_message,
    get_input_config_for_step,
    get_or_create_session,
    process_chat_turn,
)
from ..services.robot_manager import serialize_chat_message

router = APIRouter(prefix="/api/chat", tags=["Hybrid Chatbot"])


@router.get("/history")
def get_chat_history(db: Session = Depends(get_db)):
    msgs = ensure_welcome_message(db)
    session = get_or_create_session(db)
    last_msg = serialize_chat_message(msgs[-1]) if msgs else None
    qr = last_msg["quick_replies"] if last_msg else []
    if not qr and session.step == "IDLE":
        qr = [r.model_dump() for r in MAIN_MENU_REPLIES]
    return {
        "messages": [serialize_chat_message(m) for m in msgs],
        "step": session.step,
        "input_config": get_input_config_for_step(session.step).model_dump(),
        "quick_replies": qr,
    }


@router.post("/message")
async def send_chat_message(data: ChatMessageIn, db: Session = Depends(get_db)):
    return await process_chat_turn(db, data.text, username=data.username)


@router.post("/reset")
def reset_chat(db: Session = Depends(get_db)):
    db.query(ChatMessage).delete()
    session = get_or_create_session(db)
    session.step = "IDLE"
    session.draft_section = None
    session.draft_box_id = None
    db.commit()
    msgs = ensure_welcome_message(db)
    last_msg = serialize_chat_message(msgs[-1])
    return {
        "messages": [last_msg],
        "step": session.step,
        "input_config": get_input_config_for_step(session.step).model_dump(),
        "quick_replies": last_msg["quick_replies"],
    }
