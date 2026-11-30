import json
import re
from typing import Any, List, Optional, Tuple
from sqlalchemy.orm import Session

from ..config import VALID_SECTIONS
from ..models import ChatMessage, ChatSessionState, Hazard, Mission, WarehouseMarker
from ..schemas import InputConfig, QuickReply
from .robot_manager import robot_manager, serialize_chat_message

MAIN_MENU_REPLIES = [
    QuickReply(label="📦 طلب كرتونة من المخزن", value="START_REQUEST", variant="primary"),
    QuickReply(label="🔋 فحص حالة الروبوت", value="CHECK_STATUS", variant="default"),
    QuickReply(label="🚨 عرض المفقودات والعوائق", value="VIEW_HAZARDS", variant="default"),
]

def get_or_create_session(db: Session, session_key: str = "default") -> ChatSessionState:
    state = db.query(ChatSessionState).filter(ChatSessionState.session_key == session_key).first()
    if not state:
        state = ChatSessionState(session_key=session_key, step="IDLE")
        db.add(state)
        db.commit()
        db.refresh(state)
    return state

def get_input_config_for_step(step: str) -> InputConfig:
    if step == "AWAITING_SECTION":
        return InputConfig(
            allow_text=True,
            input_type="text",
            placeholder="اكتب السكشن (مثال: A) أو اضغط تخطي...",
        )
    if step == "AWAITING_BOX_NAME":
        return InputConfig(
            allow_text=True,
            input_type="text",
            placeholder="اكتب اسم الصندوق (اختياري) أو اضغط تخطي...",
        )
    if step == "AWAITING_BOX_ID":
        return InputConfig(
            allow_text=True,
            input_type="text",
            placeholder="اكتب رقم الصندوق (اختياري) أو اضغط تخطي...",
        )
    if step == "AWAITING_DESTINATION":
        return InputConfig(
            allow_text=True,
            input_type="text",
            placeholder="اكتب أو اختر خط الإنتاج (مثال: خط الإنتاج 1)...",
        )
    return InputConfig(
        allow_text=True,
        input_type="text",
        placeholder="اكتب هنا أو اضغط لعرض الأوامر والاختيارات...",
    )

def ensure_welcome_message(db: Session) -> List[ChatMessage]:
    msgs = db.query(ChatMessage).order_by(ChatMessage.id.asc()).all()
    if not msgs:
        welcome = ChatMessage(
            sender="bot",
            text="أهلاً بك في منصة RoboLink (Group 20316) 🤖\nأنا مساعدك الذكي للتحكم بروبوت المستودع. ماذا تريد أن تفعل الآن؟",
            quick_replies_json=json.dumps([r.model_dump() for r in MAIN_MENU_REPLIES]),
        )
        db.add(welcome)
        db.commit()
        db.refresh(welcome)
        msgs = [welcome]
    return msgs

async def process_chat_turn(
    db: Session,
    raw_text: str,
    username: str = "operator",
) -> dict[str, Any]:
    text = raw_text.strip()
    session = get_or_create_session(db)

    display_map = {
        "START_REQUEST": "📦 طلب كرتونة من المخزن",
        "CHECK_STATUS": "🔋 فحص حالة الروبوت",
        "VIEW_HAZARDS": "🚨 عرض المفقودات والعوائق",
        "CANCEL_FLOW": "❌ إلغاء الطلب",
        "RESUME_ESTOP": "🔄 إعادة تشغيل الروبوت (Resume)",
    }
    user_display = display_map.get(text, text)
    if text.startswith("CONFIRM_LOAD:"):
        user_display = "✅ تم وضع الكرتونة على الروبوت"
    elif text.startswith("RESOLVE_HAZARD:"):
        user_display = "🧹 تم إزالة العائق"

    user_msg = ChatMessage(sender="user", text=user_display)
    db.add(user_msg)
    db.commit()
    db.refresh(user_msg)

    bot_text = ""
    card_type: Optional[str] = None
    card_data: Optional[dict[str, Any]] = None
    quick_replies: List[QuickReply] = []

    if text == "CANCEL_FLOW":
        session.step = "IDLE"
        session.draft_section = None
        session.draft_box_id = None
        db.commit()
        bot_text = "تم إلغاء الخطوة الحالية. كيف أقدر أساعدك الآن؟"
        quick_replies = MAIN_MENU_REPLIES

    elif text == "RESUME_ESTOP":
        await robot_manager.reset_estop(db)
        session.step = "IDLE"
        db.commit()
        bot_text = "✅ تم إعادة تفعيل الروبوت بنجاح وهو جاهز لاستقبال المهام."
        quick_replies = MAIN_MENU_REPLIES

    elif text.startswith("CONFIRM_LOAD:"):
        mission_id = int(text.split(":", 1)[1])
        mission = db.query(Mission).filter(Mission.id == mission_id).first()
        if mission and mission.status == "WAITING_FOR_LOAD":
            mission.status = "MOVING_TO_DELIVERY"
            robot_manager.state = "MOVING_TO_DELIVERY"
            db.commit()
            await robot_manager.send_to_robot({"type": "LOAD_CONFIRMED", "mission_id": mission.id})
            await robot_manager.broadcast_to_clients("telemetry", robot_manager.get_telemetry(db))
            await robot_manager.broadcast_to_clients("mission_update", robot_manager._mission_dict(mission))
            bot_text = f"🚀 ممتاز! تم تأكيد تحميل كرتونة #{mission.box_id}. الروبوت في طريقه الآن إلى {mission.destination}."
            card_type = "mission_progress"
            card_data = robot_manager._mission_dict(mission)
        else:
            bot_text = "⚠️ هذه المهمة ليست في مرحلة انتظار التحميل حالياً."
            quick_replies = MAIN_MENU_REPLIES

    elif text.startswith("RESOLVE_HAZARD:"):
        hazard_id = int(text.split(":", 1)[1])
        hazard = db.query(Hazard).filter(Hazard.id == hazard_id).first()
        if hazard:
            from ..models import utcnow
            hazard.status = "RESOLVED"
            hazard.resolved_at = utcnow()
            db.commit()
            await robot_manager.send_to_robot({"type": "HAZARD_RESOLVED", "hazard_id": hazard.id})
            await robot_manager.broadcast_to_clients(
                "hazard_update",
                {"id": hazard.id, "status": "RESOLVED"},
            )
            bot_text = f"🧹 شكراً لك! تم تسجيل إزالة العائق #{hazard.id}، وتم إرسال إشارة للروبوت لاستئناف الحركة."
        else:
            bot_text = "⚠️ لم يتم العثور على البلاغ المحدد."
        quick_replies = MAIN_MENU_REPLIES

    elif text == "START_REQUEST":
        session.step = "AWAITING_SECTION"
        session.draft_section = None
        session.draft_box_name = None
        session.draft_box_id = None
        db.commit()
        bot_text = "تمام! 📦 اكتب **السكشن** المطلوب (أو اختر من الأقسام المضافة / تخطي):"
        sec_markers = db.query(WarehouseMarker).filter(WarehouseMarker.category == "SECTION").all()
        quick_replies = [
            QuickReply(
                label=m.label,
                value=m.code.replace("SECTION_", "", 1) if m.code.startswith("SECTION_") else m.label,
                variant="primary",
            )
            for m in sec_markers
        ]
        quick_replies.extend([
            QuickReply(label="⏭️ تخطي (غير محدد)", value="SKIP", variant="default"),
            QuickReply(label="❌ إلغاء", value="CANCEL_FLOW", variant="danger"),
        ])

    elif text == "CHECK_STATUS":
        tel = robot_manager.get_telemetry(db)
        status_label = "متصل وجاهز 🟢" if tel["connected"] and not tel["e_stop_active"] else (
            "متوقف للطوارئ 🛑" if tel["e_stop_active"] else "غير متصل 🔴"
        )
        bot_text = (
            f"📊 **تقرير حالة الروبوت اللحظية:**\n"
            f"• الاتصال: {status_label}\n"
            f"• الحالة الحالية: `{tel['state']}`\n"
            f"• البطارية: `🔋 {tel['battery']}%`\n"
            f"• الموقع الحالي: `{tel['current_zone']}`\n"
            f"• مهام في الطابور: `{tel['queued_count']}`"
        )
        card_type = "status"
        card_data = tel
        quick_replies = MAIN_MENU_REPLIES

    elif text == "VIEW_HAZARDS":
        open_hazards = db.query(Hazard).filter(Hazard.status == "NEW").order_by(Hazard.id.desc()).all()
        if not open_hazards:
            bot_text = "✅ لا توجد عوائق أو مفقودات مسجلة حالياً! الممرات سالكة تماماً."
        else:
            latest = open_hazards[0]
            bot_text = f"🚨 يوجد **{len(open_hazards)}** عائق/مفقودات بانتظار الإزالة. إليك أحدث بلاغ تم رصده في ({latest.location}):"
            card_type = "hazard"
            card_data = {
                "id": latest.id,
                "title": latest.title,
                "location": latest.location,
                "image_url": latest.image_url,
                "status": latest.status,
            }
            quick_replies = [
                QuickReply(label="🧹 تم إزالة العائق", value=f"RESOLVE_HAZARD:{latest.id}", variant="success"),
                QuickReply(label="📦 طلب كرتونة", value="START_REQUEST", variant="primary"),
            ]
        if not quick_replies:
            quick_replies = MAIN_MENU_REPLIES

    elif session.step == "AWAITING_SECTION":
        if text == "SKIP":
            sec = "عام"
        else:
            sec = re.sub(r"^(سكشن|section)\s*", "", text, flags=re.IGNORECASE).strip()
            if len(sec) <= 2:
                sec = sec.upper()
        session.draft_section = sec or "عام"
        session.step = "AWAITING_BOX_NAME"
        db.commit()
        bot_text = f"تمام، تم تحديد السكشن: **{session.draft_section}** ✅.\nاكتب الآن **اسم الصندوق** (اختياري، أو اختر من المواد المضافة / تخطي):"
        box_markers = db.query(WarehouseMarker).filter(WarehouseMarker.category == "BOX").all()
        quick_replies = [
            QuickReply(label=m.label, value=m.label, variant="primary")
            for m in box_markers
        ]
        quick_replies.extend([
            QuickReply(label="⏭️ تخطي", value="SKIP", variant="default"),
            QuickReply(label="❌ إلغاء", value="CANCEL_FLOW", variant="danger"),
        ])

    elif session.step == "AWAITING_BOX_NAME":
        session.draft_box_name = "صندوق" if text == "SKIP" else text
        session.step = "AWAITING_BOX_ID"
        db.commit()
        bot_text = f"ممتاز! (**{session.draft_box_name}** — سكشن **{session.draft_section}**) ✅.\nاكتب الآن **رقم الصندوق** (اختياري، أو اضغط تخطي):"
        box_markers = db.query(WarehouseMarker).filter(WarehouseMarker.category == "BOX").all()
        quick_replies = [
            QuickReply(
                label=f"#{m.code.replace('BOX_', '', 1)}",
                value=m.code.replace("BOX_", "", 1),
                variant="primary",
            )
            for m in box_markers
        ]
        quick_replies.extend([
            QuickReply(label="⏭️ تخطي", value="SKIP", variant="default"),
            QuickReply(label="❌ إلغاء", value="CANCEL_FLOW", variant="danger"),
        ])

    elif session.step == "AWAITING_BOX_ID":
        session.draft_box_id = "—" if text == "SKIP" else text
        session.step = "AWAITING_DESTINATION"
        db.commit()
        bot_text = f"تمام! (**{session.draft_box_name} #{session.draft_box_id}** في سكشن **{session.draft_section}**).\nأين تريد استلامه؟ (اكتب اسم المكان أو اختر من الخطوط المضافة):"
        line_markers = db.query(WarehouseMarker).filter(WarehouseMarker.category == "LINE").all()
        quick_replies = [
            QuickReply(label=f"🏭 {m.label}", value=m.label, variant="primary")
            for m in line_markers
        ]
        quick_replies.append(QuickReply(label="❌ إلغاء", value="CANCEL_FLOW", variant="danger"))

    elif session.step == "AWAITING_DESTINATION":
        dest = text
        if dest in ("1", "خط 1", "line 1", "Line 1"):
            dest = "خط الإنتاج 1"
        elif dest in ("2", "خط 2", "line 2", "Line 2"):
            dest = "خط الإنتاج 2"

        mission = Mission(
            section=session.draft_section or "A",
            box_name=session.draft_box_name or "صندوق",
            box_id=session.draft_box_id or "1",
            destination=dest,
            status="QUEUED",
            requested_by=username,
        )
        db.add(mission)
        db.commit()
        db.refresh(mission)

        session.step = "IDLE"
        session.draft_section = None
        session.draft_box_name = None
        session.draft_box_id = None
        db.commit()

        _, dispatch_msg = await robot_manager.dispatch_mission(db, mission)
        bot_text = dispatch_msg
        card_type = "mission_progress"
        card_data = robot_manager._mission_dict(mission)
        quick_replies = MAIN_MENU_REPLIES

    else:
        bot_text = "اختر إحدى الأوامر الجاهزة من الأزرار أدناه للتحكم بالروبوت 👇"
        quick_replies = MAIN_MENU_REPLIES

    bot_msg = ChatMessage(
        sender="bot",
        text=bot_text,
        card_type=card_type,
        card_data_json=json.dumps(card_data) if card_data else None,
        quick_replies_json=json.dumps([r.model_dump() for r in quick_replies]) if quick_replies else None,
    )
    db.add(bot_msg)
    db.commit()
    db.refresh(bot_msg)

    return {
        "user_message": serialize_chat_message(user_msg),
        "bot_message": serialize_chat_message(bot_msg),
        "step": session.step,
        "input_config": get_input_config_for_step(session.step).model_dump(),
        "quick_replies": [r.model_dump() for r in quick_replies],
    }
