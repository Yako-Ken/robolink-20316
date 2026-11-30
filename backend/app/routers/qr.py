import io
import segno
from PIL import Image, ImageDraw
from fastapi import APIRouter, Query
from fastapi.responses import StreamingResponse

router = APIRouter(prefix="/api/qr", tags=["QR Generator"])


@router.get("/generate")
def generate_qr(
    code: str = Query(..., min_length=1, max_length=64),
    label: str = Query("", max_length=64),
    download: bool = Query(False),
):
    clean_code = code.strip().upper()
    display_label = label.strip() or clean_code

    buf_qr = io.BytesIO()
    qr = segno.make(clean_code, error="H", micro=False)
    qr.save(buf_qr, kind="png", scale=10, border=4)
    buf_qr.seek(0)

    qr_img = Image.open(buf_qr).convert("RGB")
    w, h = qr_img.size

    card_w = max(w + 48, 320)
    card_h = h + 108
    card = Image.new("RGB", (card_w, card_h), (255, 255, 255))
    draw = ImageDraw.Draw(card)

    # Navy Header matching Group 20316 poster
    draw.rectangle([0, 0, card_w, 42], fill=(23, 46, 92))
    draw.text((16, 14), "ROBOLINK 20316  |  QR MARKER", fill=(224, 242, 254))

    qr_x = (card_w - w) // 2
    card.paste(qr_img, (qr_x, 52))

    draw.rectangle([0, card_h - 44, card_w, card_h], fill=(241, 245, 249))
    draw.text((16, card_h - 32), f"CODE: {clean_code}  |  {display_label}", fill=(15, 23, 42))
    draw.rectangle([0, 0, card_w - 1, card_h - 1], outline=(30, 58, 138), width=3)

    out = io.BytesIO()
    card.save(out, format="PNG")
    out.seek(0)

    headers = {}
    if download:
        headers["Content-Disposition"] = f'attachment; filename="{clean_code}.png"'

    return StreamingResponse(out, media_type="image/png", headers=headers)
