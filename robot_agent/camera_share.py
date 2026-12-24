"""Capture-only RoboLink robot connection. Run on the computer with the camera."""

import asyncio
import json
import os

import cv2
from websockets.asyncio.client import connect
from websockets.exceptions import ConnectionClosed, InvalidStatus


def capture(device):
    camera = cv2.VideoCapture(device)
    try:
        success, frame = camera.read()
        if success:
            encoded, jpg = cv2.imencode('.jpg', frame)
            if encoded:
                return jpg.tobytes()
        return b''
    finally:
        camera.release()


async def main():
    endpoint = os.environ['ROBOLINK_CAMERA_WS']
    key = os.environ['ROBOLINK_CAMERA_KEY']
    device = int(os.environ.get('ROBOT_CAMERA_INDEX', '0'))
    while True:
        try:
            async with connect(endpoint, additional_headers={'Authorization': f'Bearer {key}'}) as socket:
                print('RoboLink camera connected', flush=True)
                async for raw in socket:
                    message = json.loads(raw)
                    request_id = message.get('id', '')
                    if message.get('type') == 'capture' and len(request_id) == 32 and request_id.isascii():
                        jpg = await asyncio.to_thread(capture, device)
                        await socket.send(request_id.encode('ascii') + jpg)
        except (OSError, ConnectionClosed, InvalidStatus, TimeoutError) as error:
            print(f'Camera connection interrupted: {type(error).__name__}', flush=True)
        await asyncio.sleep(3)


if __name__ == '__main__':
    asyncio.run(main())
