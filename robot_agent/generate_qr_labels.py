from pathlib import Path
import segno
from PIL import Image, ImageDraw

OUT_DIR = Path(__file__).resolve().parent / "qr_labels"
OUT_DIR.mkdir(parents=True, exist_ok=True)

LABELS = [
    ("SECTION_A", "SECTION A - المخزن"),
    ("SECTION_B", "SECTION B - المخزن"),
    ("SECTION_C", "SECTION C - المخزن"),
    ("SECTION_D", "SECTION D - المخزن"),
    ("LINE_1", "PRODUCTION LINE 1"),
    ("LINE_2", "PRODUCTION LINE 2"),
    ("BOX_1", "BOX #1"),
    ("BOX_5", "BOX #5"),
]


def make_qr_card(code: str, subtitle: str):
    qr_tmp = OUT_DIR / f"_tmp_{code}.png"
    qr = segno.make(code, error="H", micro=False)
    qr.save(str(qr_tmp), scale=12, border=4)

    qr_img = Image.open(qr_tmp).convert("RGB")
    w, h = qr_img.size

    card_w = max(w + 60, 340)
    card_h = h + 120
    card = Image.new("RGB", (card_w, card_h), (255, 255, 255))
    draw = ImageDraw.Draw(card)

    # Navy header matching Group 20316 poster
    draw.rectangle([0, 0, card_w, 46], fill=(23, 46, 92))
    draw.text((20, 16), "ROBOLINK 20316  |  QR MARKER", fill=(224, 242, 254))

    # Paste QR centered
    qr_x = (card_w - w) // 2
    card.paste(qr_img, (qr_x, 60))

    # Footer label
    draw.rectangle([0, card_h - 48, card_w, card_h], fill=(241, 245, 249))
    draw.text((20, card_h - 36), f"CODE: {code}   ({subtitle})", fill=(15, 23, 42))

    # Border
    draw.rectangle([0, 0, card_w - 1, card_h - 1], outline=(30, 58, 138), width=3)

    card.save(OUT_DIR / f"{code}.png")
    qr_tmp.unlink(missing_ok=True)


if __name__ == "__main__":
    for code, sub in LABELS:
        make_qr_card(code, sub)
    print(f"Generated {len(LABELS)} printable QR labels in: {OUT_DIR}")
