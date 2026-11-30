import uuid
from pathlib import Path
from fastapi import UploadFile
from ..config import UPLOAD_DIR


async def save_hazard_image(file: UploadFile) -> str:
    """Save an uploaded hazard image and return its public URL path."""
    ext = Path(file.filename or "hazard.jpg").suffix or ".jpg"
    filename = f"hazard_{uuid.uuid4().hex[:12]}{ext}"
    dest = UPLOAD_DIR / filename
    content = await file.read()
    dest.write_bytes(content)
    return f"/uploads/{filename}"
