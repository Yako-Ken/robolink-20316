"""Local RoboLink image inference service for the chat preview."""

import asyncio
import base64
from contextlib import asynccontextmanager
from io import BytesIO
import os
from pathlib import Path
from secrets import compare_digest
from threading import Lock
from uuid import uuid4

from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.staticfiles import StaticFiles
import numpy as np
from PIL import Image, ImageOps, UnidentifiedImageError
import torch
from torch import nn
from ultralytics import YOLO
from ultralytics.nn.modules.block import Attention, Bottleneck, C2PSA, C3k, C3k2, DFL, PSABlock, SPPF
from ultralytics.nn.modules.conv import Concat, Conv, DWConv
from ultralytics.nn.modules.head import Detect
from ultralytics.nn.tasks import DetectionModel
from starlette.concurrency import run_in_threadpool


MAX_BYTES = 8 * 1024 * 1024
MAX_PIXELS = 16_000_000
PREDICT_LOCK = Lock()
UPLOAD_SLOTS = asyncio.Semaphore(2)
YOLO11_TYPES = [
    DetectionModel, Attention, Bottleneck, C2PSA, C3k, C3k2, DFL, PSABlock, SPPF,
    Concat, Conv, DWConv, Detect, nn.SiLU, nn.BatchNorm2d, nn.ModuleList,
    nn.Sequential, nn.Conv2d, nn.Identity, nn.MaxPool2d, nn.Upsample, set,
]


class CameraLink:
    socket: WebSocket | None = None
    request_id: str = ''
    result: asyncio.Future | None = None

    async def capture(self):
        if self.socket is None:
            raise HTTPException(503, 'كاميرا الروبوت غير متصلة.')
        if self.result is not None:
            raise HTTPException(409, 'في طلب تصوير شغّال بالفعل.')
        self.request_id = uuid4().hex
        self.result = asyncio.get_running_loop().create_future()
        try:
            await self.socket.send_json({'type': 'capture', 'id': self.request_id})
            return await asyncio.wait_for(self.result, timeout=8)
        except TimeoutError as error:
            raise HTTPException(504, 'الكاميرا اتأخرت في إرسال الصورة.') from error
        except (OSError, RuntimeError, WebSocketDisconnect) as error:
            raise HTTPException(503, 'اتصال كاميرا الروبوت انقطع.') from error
        finally:
            if not self.result.done():
                self.result.cancel()
            self.result = None
            self.request_id = ''


camera = CameraLink()


def camera_authorized(value):
    secret = os.environ.get('ROBOLINK_CAMERA_KEY')
    return bool(secret and compare_digest(value.encode('utf-8'), secret.encode('utf-8')))


@asynccontextmanager
async def lifespan(app):
    paths = [Path(os.environ[key]).resolve(strict=True) for key in (
        'ROBOLINK_PERSON_WEIGHTS', 'ROBOLINK_BOX_WEIGHTS',
    )]
    os.environ['TORCH_FORCE_WEIGHTS_ONLY_LOAD'] = '1'
    with torch.serialization.safe_globals(YOLO11_TYPES):
        app.state.detectors = tuple(YOLO(str(path)) for path in paths)
    yield


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None)


@app.get('/api/vision/health')
def health():
    return {'ready': True}


def analyze(data, detectors):
    try:
        with Image.open(BytesIO(data)) as source:
            if source.format not in {'JPEG', 'PNG', 'WEBP'}:
                raise HTTPException(415, 'اختار صورة PNG أو JPEG أو WebP.')
            if source.width * source.height > MAX_PIXELS:
                raise HTTPException(413, 'أبعاد الصورة كبيرة جدًا.')
            rgb = ImageOps.exif_transpose(source).convert('RGB')
    except (OSError, UnidentifiedImageError, Image.DecompressionBombError) as error:
        raise HTTPException(400, 'الملف مش صورة سليمة.') from error

    frame = np.ascontiguousarray(np.asarray(rgb)[:, :, ::-1])
    people_model, box_model = detectors
    with PREDICT_LOCK:
        people = people_model.predict(frame, classes=[0], conf=0.50, device='cpu', verbose=False)[0]
        boxes = box_model.predict(frame, conf=0.50, device='cpu', verbose=False)[0]
        annotated = boxes.plot(img=people.plot(img=frame.copy()))

    output = Image.fromarray(annotated[:, :, ::-1])
    output.thumbnail((1600, 1600))
    encoded = BytesIO()
    output.save(encoded, format='JPEG', quality=92)
    return {
        'people': len(people.boxes),
        'boxes': len(boxes.boxes),
        'image_url': 'data:image/jpeg;base64,' + base64.b64encode(encoded.getvalue()).decode('ascii'),
    }


@app.post('/api/vision/detect')
async def detect(request: Request):
    if UPLOAD_SLOTS.locked():
        raise HTTPException(429, 'في صور بيتعمل لها تحليل دلوقتي. جرّب بعد لحظة.')
    async with UPLOAD_SLOTS:
        data = bytearray()
        async for chunk in request.stream():
            if len(data) + len(chunk) > MAX_BYTES:
                raise HTTPException(413, 'أقصى حجم للصورة 8 ميجا.')
            data.extend(chunk)
        return await run_in_threadpool(analyze, data, request.app.state.detectors)


@app.get('/api/vision/robot/status')
def robot_status():
    return {'connected': camera.socket is not None}


@app.post('/api/vision/robot/capture')
async def robot_capture(request: Request):
    if not camera_authorized(request.headers.get('X-RoboLink-Camera-Key', '')):
        raise HTTPException(403, 'كود وصول الكاميرا غير صحيح.')
    picture = await camera.capture()
    return await run_in_threadpool(analyze, picture, request.app.state.detectors)


@app.websocket('/ws/vision/robot')
async def robot_socket(socket: WebSocket):
    if not camera_authorized(socket.headers.get('Authorization', '').removeprefix('Bearer ')):
        await socket.close(code=1008)
        return
    if camera.socket is not None:
        await socket.close(code=1013)
        return
    camera.socket = socket
    try:
        await socket.accept()
        while True:
            frame = await socket.receive_bytes()
            result = camera.result
            if not result or result.done() or frame[:32] != camera.request_id.encode('ascii'):
                continue
            picture = frame[32:]
            if not picture or len(picture) > MAX_BYTES:
                result.set_exception(HTTPException(502, 'الروبوت لم يرسل صورة صالحة.'))
            else:
                result.set_result(picture)
    except WebSocketDisconnect:
        pass
    finally:
        camera.socket = None
        if camera.result is not None and not camera.result.done():
            camera.result.set_exception(HTTPException(503, 'كاميرا الروبوت فصلت.'))


if os.environ.get('ROBOLINK_SHARE_WEB_ROOT'):
    app.mount('/', StaticFiles(directory=os.environ['ROBOLINK_SHARE_WEB_ROOT'], html=True), name='share')
