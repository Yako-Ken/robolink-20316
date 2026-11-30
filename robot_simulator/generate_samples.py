from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

OUT_DIR = Path(__file__).resolve().parent / "sample_images"
OUT_DIR.mkdir(parents=True, exist_ok=True)


def create_camera_capture(filename: str, label: str, object_color: tuple, floor_color=(45, 52, 64)):
    img = Image.new("RGB", (640, 400), floor_color)
    draw = ImageDraw.Draw(img)

    # Draw warehouse floor grid tiles
    for x in range(0, 640, 80):
        draw.line([(x, 0), (x, 400)], fill=(60, 68, 82), width=2)
    for y in range(0, 400, 80):
        draw.line([(0, y), (640, y)], fill=(60, 68, 82), width=2)

    # Draw hazard / foreign object on floor
    draw.rounded_rectangle([210, 130, 430, 290], radius=18, fill=object_color, outline=(255, 210, 60), width=4)
    draw.line([(230, 150), (410, 270)], fill=(255, 255, 255), width=3)
    draw.line([(410, 150), (230, 270)], fill=(255, 255, 255), width=3)

    # Camera HUD overlay
    draw.rectangle([0, 0, 640, 44], fill=(10, 18, 36))
    draw.ellipse([16, 14, 30, 28], fill=(239, 68, 68))
    draw.text((40, 14), f"CAM-01 LIVE CAPTURE  |  {label}", fill=(226, 232, 240))

    # Bounding box reticle
    draw.rectangle([195, 115, 445, 305], outline=(239, 68, 68), width=3)
    draw.rectangle([195, 92, 370, 115], fill=(239, 68, 68))
    draw.text((202, 97), "FOREIGN_OBJECT 94%", fill=(255, 255, 255))

    img.save(OUT_DIR / filename)


if __name__ == "__main__":
    create_camera_capture("obstacle_cable.jpg", "CORRIDOR B - UNKNOWN ITEM", (180, 83, 9))
    create_camera_capture("obstacle_tool.jpg", "SECTION A - DROPPED TOOL", (30, 64, 175))
    print("Sample images created in", OUT_DIR)
