from datetime import datetime
from typing import Any, List, Optional
from pydantic import BaseModel, Field

class UserRegister(BaseModel):
    username: str = Field(..., min_length=2, max_length=64)
    full_name: str = Field(..., min_length=2, max_length=120)
    password: str = Field(..., min_length=3, max_length=128)
    role: str = "worker"

class UserLogin(BaseModel):
    username: str
    password: str

class UserOut(BaseModel):
    id: int
    username: str
    full_name: str
    role: str

    class Config:
        from_attributes = True

class AuthResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut

class InputConfig(BaseModel):
    allow_text: bool = False
    input_type: str = "text"  # text | number | none
    placeholder: str = "اختر من الخيارات أعلاه..."

class QuickReply(BaseModel):
    label: str
    value: str
    variant: str = "default"  # default | primary | success | danger

class ChatMessageIn(BaseModel):
    text: str = Field(..., min_length=1, max_length=200)
    is_quick_reply: bool = False
    username: str = "operator"

class ChatMessageOut(BaseModel):
    id: int
    sender: str
    text: str
    card_type: Optional[str] = None
    card_data: Optional[dict[str, Any]] = None
    quick_replies: List[QuickReply] = []
    created_at: datetime

class ChatTurnResponse(BaseModel):
    user_message: ChatMessageOut
    bot_message: ChatMessageOut
    step: str
    input_config: InputConfig
    quick_replies: List[QuickReply] = []

class MissionCreate(BaseModel):
    section: str
    box_name: str = "صندوق"
    box_id: str
    destination: str
    requested_by: str = "operator"

class MissionOut(BaseModel):
    id: int
    section: str
    box_name: str
    box_id: str
    destination: str
    status: str
    failure_reason: Optional[str] = None
    requested_by: str
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True

class HazardOut(BaseModel):
    id: int
    title: str
    location: str
    image_url: str
    status: str
    created_at: datetime
    resolved_at: Optional[datetime] = None

    class Config:
        from_attributes = True

class RobotTelemetryOut(BaseModel):
    connected: bool
    state: str
    battery: int
    x: float
    y: float
    current_zone: str
    active_mission_id: Optional[int] = None
    queued_count: int = 0
    e_stop_active: bool = False
    last_heartbeat_age_sec: Optional[float] = None


class MarkerCreate(BaseModel):
    code: str = Field(..., min_length=1, max_length=64)
    category: str = Field(..., pattern="^(SECTION|LINE|BOX)$")
    label: str = Field(..., min_length=1, max_length=120)
    x: Optional[float] = None
    y: Optional[float] = None


class MarkerUpdate(BaseModel):
    x: float
    y: float
    label: Optional[str] = None


class MarkerOut(BaseModel):
    id: int
    code: str
    category: str
    label: str
    x: float
    y: float

    class Config:
        from_attributes = True
