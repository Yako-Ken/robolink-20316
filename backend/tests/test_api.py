import io
import json
from PIL import Image
from fastapi.testclient import TestClient
from app.main import app

def make_test_jpeg() -> bytes:
    img = Image.new("RGB", (64, 64), (30, 58, 138))
    buf = io.BytesIO()
    img.save(buf, format="JPEG")
    return buf.getvalue()

def run_all_tests():
    with TestClient(app) as client:
        r = client.get("/")
        assert r.status_code == 200

        m_res = client.post("/api/markers", json={"code": "SECTION_E", "category": "SECTION", "label": "سكشن E"})
        assert m_res.status_code == 200
        m_id_marker = m_res.json()["id"]
        assert len(client.get("/api/markers").json()) >= 1
        assert client.patch(f"/api/markers/{m_id_marker}", json={"x": 40.0, "y": 30.0}).json()["x"] == 40.0
        assert client.delete(f"/api/markers/{m_id_marker}").status_code == 200

        qr_res = client.get("/api/qr/generate?code=SECTION_A")
        assert qr_res.status_code == 200
        assert qr_res.headers["content-type"] == "image/png"

        reg = client.post(
            "/api/auth/register",
            json={"username": "reem_test", "full_name": "Reem Ehab", "password": "123", "role": "worker"},
        )
        assert reg.status_code in (200, 400)
        login = client.post("/api/auth/login", json={"username": "reem_test", "password": "123"})
        assert login.status_code == 200

        with client.websocket_connect("/ws/robot") as robot_ws:
            robot_ws.send_text(
                json.dumps({"type": "HEARTBEAT", "battery": 95, "x": 10, "y": 85, "zone": "Docking Station", "state": "IDLE"})
            )
            tel = client.get("/api/robot/telemetry").json()
            assert tel["connected"] is True

            client.post("/api/chat/reset")
            assert client.post("/api/chat/message", json={"text": "START_REQUEST", "is_quick_reply": True}).json()["step"] == "AWAITING_SECTION"
            assert client.post("/api/chat/message", json={"text": "A"}).json()["step"] == "AWAITING_BOX_NAME"
            assert client.post("/api/chat/message", json={"text": "كابلات"}).json()["step"] == "AWAITING_BOX_ID"
            assert client.post("/api/chat/message", json={"text": "5"}).json()["step"] == "AWAITING_DESTINATION"
            assert client.post("/api/chat/message", json={"text": "خط الإنتاج 1", "is_quick_reply": True}).json()["step"] == "IDLE"

            cmd = json.loads(robot_ws.receive_text())
            assert cmd["type"] == "FETCH_BOX"
            m_id = cmd["mission_id"]

            robot_ws.send_text(json.dumps({"type": "MISSION_STATUS", "mission_id": m_id, "status": "WAITING_FOR_LOAD"}))
            assert client.post(f"/api/missions/{m_id}/confirm-load").status_code == 200
            assert json.loads(robot_ws.receive_text())["type"] == "LOAD_CONFIRMED"
            robot_ws.send_text(json.dumps({"type": "MISSION_STATUS", "mission_id": m_id, "status": "DELIVERED"}))

            hz = client.post(
                "/api/hazards/upload",
                data={"title": "عائق حقيقي", "location": "ممر A"},
                files={"file": ("capture.jpg", make_test_jpeg(), "image/jpeg")},
            )
            assert hz.status_code == 200
            hz_id = hz.json()["id"]
            assert client.post(f"/api/hazards/{hz_id}/resolve").json()["status"] == "RESOLVED"

            assert client.post("/api/robot/estop").json()["telemetry"]["e_stop_active"] is True
            assert client.post("/api/robot/reset-estop").json()["telemetry"]["e_stop_active"] is False

    print("ALL_PRODUCTION_TESTS_PASSED")

if __name__ == "__main__":
    run_all_tests()
