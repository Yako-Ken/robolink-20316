"""Small serverless YOLO inference bundle. Model weights are server-only."""

import base64
from functools import lru_cache
from io import BytesIO
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
import numpy as np
import onnxruntime as ort
from PIL import Image, ImageDraw, ImageFont, ImageOps
from starlette.concurrency import run_in_threadpool


app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
MODELS = Path(__file__).resolve().parent / 'models'
MAX_BYTES = 4_000_000
MAX_PIXELS = 16_000_000
CONFIDENCE = 0.50
NMS_IOU = 0.70


@lru_cache(maxsize=2)
def session(name):
    options = ort.SessionOptions()
    options.intra_op_num_threads = 1
    options.inter_op_num_threads = 1
    return ort.InferenceSession(str(MODELS / f'{name}.onnx'), options, providers=['CPUExecutionProvider'])


def prepare(image):
    width, height = image.size
    scale = 640 / max(width, height)
    resized = (max(1, round(width * scale)), max(1, round(height * scale)))
    pad_x = (640 - resized[0]) % 32
    pad_y = (640 - resized[1]) % 32
    left, top = pad_x // 2, pad_y // 2
    padded = Image.new('RGB', (resized[0] + pad_x, resized[1] + pad_y), (114, 114, 114))
    padded.paste(image.resize(resized, Image.Resampling.BILINEAR), (left, top))
    pixels = np.asarray(padded, dtype=np.float32).transpose(2, 0, 1)[None] / 255.0
    return np.ascontiguousarray(pixels), scale, np.array([left, top, left, top])


def suppress(rectangles, scores):
    order = np.argsort(-scores, kind='stable')[:3000]
    areas = np.prod(np.maximum(0, rectangles[:, 2:] - rectangles[:, :2]), axis=1)
    while len(order):
        current, remainder = order[0], order[1:]
        yield current
        first = rectangles[current]
        rest = rectangles[remainder]
        overlap = np.maximum(0, np.minimum(first[2:], rest[:, 2:]) - np.maximum(first[:2], rest[:, :2]))
        intersection = np.prod(overlap, axis=1)
        union = areas[current] + areas[remainder] - intersection
        order = remainder[intersection <= NMS_IOU * union]


def predict(name, prepared, size):
    pixels, scale, offset = prepared
    model = session(name)
    rows = model.run(None, {model.get_inputs()[0].name: pixels})[0][0].T
    # Class 0 means person in the COCO model and box in the custom model.
    rows = rows[(rows[:, 4] >= CONFIDENCE) & (rows[:, 4:].argmax(axis=1) == 0)]
    center = rows[:, :2]
    half = rows[:, 2:4] / 2
    rectangles = np.column_stack((center - half, center + half))
    bounds = np.array([size[0] - 1, size[1] - 1] * 2)
    return [
        (np.clip((rectangles[index] - offset) / scale, 0, bounds), float(rows[index, 4]))
        for index in suppress(rectangles, rows[:, 4])
    ]


def analyze(data):
    try:
        with Image.open(BytesIO(data)) as source:
            if source.format not in {'JPEG', 'PNG', 'WEBP'}:
                raise HTTPException(415, 'اختار صورة PNG أو JPEG أو WebP.')
            if source.width * source.height > MAX_PIXELS:
                raise HTTPException(413, 'أبعاد الصورة كبيرة جدًا.')
            image = ImageOps.exif_transpose(source).convert('RGB')
    except (OSError, Image.DecompressionBombError) as error:
        raise HTTPException(400, 'الملف مش صورة سليمة.') from error

    image.thumbnail((1600, 1600))
    prepared = prepare(image)
    people, boxes = (predict(name, prepared, image.size) for name in ('person', 'box'))
    draw = ImageDraw.Draw(image)
    line = max(2, round(max(image.size) / 240))
    font = ImageFont.load_default(size=max(13, round(max(image.size) / 36)))
    for label, color, detections in (('person', '#2049F0', people), ('box', '#176143', boxes)):
        for coordinates, score in detections:
            x1, y1, x2, y2 = map(int, coordinates)
            text = f'{label} {score:.2f}'
            text_width = int(draw.textlength(text, font=font)) + 8
            text_height = font.size + 6
            top = max(0, y1 - text_height)
            draw.rectangle((x1, y1, x2, y2), outline=color, width=line)
            draw.rectangle((x1, top, x1 + text_width, top + text_height), fill=color)
            draw.text((x1 + 4, top + 2), text, font=font, fill='white')

    result = BytesIO()
    image.save(result, 'JPEG', quality=88)
    return {
        'people': len(people), 'boxes': len(boxes),
        'image_url': 'data:image/jpeg;base64,' + base64.b64encode(result.getvalue()).decode('ascii'),
    }


@app.get('/api/vision/health')
def health():
    session('person')
    session('box')
    return {'ready': True}


@app.post('/api/vision/detect')
async def detect(request: Request):
    data = bytearray()
    async for chunk in request.stream():
        if len(data) + len(chunk) > MAX_BYTES:
            raise HTTPException(413, 'أقصى حجم للصورة 4 ميجا.')
        data.extend(chunk)
    return await run_in_threadpool(analyze, data)
