import json
from pathlib import Path
from fastapi.testclient import TestClient
from app.main import app

SAMPLE_IMG = Path(__file__).resolve().parent.parent.parent / "robot_simulator" / "sample_images" / "obstacle_cable.jpg"


def run_all_tests():
    with TestClient(app) as client:
        # 1. Health check
        r = client.get("/")
        assert r.status_code == 200
        assert r.json()["project"] == "RoboLink 20316"

        # 2. QR Generator endpoint check
        qr_res = client.get("/api/qr/generate?code=SECTION_A")
        assert qr_res.status_code == 200
        assert qr_res.headers["content-type"] == "image/png"

        # 3. Auth register / login
        reg = client.post(
            "/api/auth/register",
            json={"username": "reem_test", "full_name": "Reem Ehab", "password": "123", "role": "worker"},
        )
        assert reg.status_code in (200, 400)
        login = client.post("/api/auth/login", json={"username": "reem_test", "password": "123"})
        assert login.status_code == 200
        assert login.json()["user"]["username"] == "reem_test"

        # 4. Connect Mock Robot via WebSocket
        with client.websocket_connect("/ws/robot") as robot_ws:
            robot_ws.send_text(
                json.dumps({"type": "HEARTBEAT", "battery": 92, "x": 10, "y": 85, "zone": "Docking Station", "state": "IDLE"})
            )
            tel = client.get("/api/robot/telemetry").json()
            assert tel["connected"] is True
            assert tel["state"] == "IDLE"

            # 5. Hybrid Chat Flow (Section -> Box Name -> Box ID -> Destination)
            client.post("/api/chat/reset")

            t1 = client.post("/api/chat/message", json={"text": "START_REQUEST", "is_quick_reply": True}).json()
            assert t1["step"] == "AWAITING_SECTION"
            assert t1["input_config"]["allow_text"] is True

            t2 = client.post("/api/chat/message", json={"text": "A"}).json()
            assert t2["step"] == "AWAITING_BOX_NAME"

            t3 = client.post("/api/chat/message", json={"text": "كابلات"}).json()
            assert t3["step"] == "AWAITING_BOX_ID"

            t4 = client.post("/api/chat/message", json={"text": "5"}).json()
            assert t4["step"] == "AWAITING_DESTINATION"

            t5 = client.post("/api/chat/message", json={"text": "خط الإنتاج 1", "is_quick_reply": True}).json()
            assert t5["step"] == "IDLE"

            # Verify robot received FETCH_BOX over WebSocket
            cmd = json.loads(robot_ws.receive_text())
            assert cmd["type"] == "FETCH_BOX"
            assert cmd["section"] == "A"
            assert cmd["box_name"] == "كابلات"
            assert cmd["box_id"] == "5"
            m_id = cmd["mission_id"]

            # Robot reports waiting for load -> Confirm load -> Delivered
            robot_ws.send_text(json.dumps({"type": "MISSION_STATUS", "mission_id": m_id, "status": "WAITING_FOR_LOAD"}))
            conf = client.post(f"/api/missions/{m_id}/confirm-load")
            assert conf.status_code == 200
            load_cmd = json.loads(robot_ws.receive_text())
            assert load_cmd["type"] == "LOAD_CONFIRMED"

            robot_ws.send_text(json.dumps({"type": "MISSION_STATUS", "mission_id": m_id, "status": "DELIVERED"}))

            # 6. Optional SKIP flow test
            client.post("/api/chat/message", json={"text": "START_REQUEST", "is_quick_reply": True})
            s1 = client.post("/api/chat/message", json={"text": "SKIP", "is_quick_reply": True}).json()
            assert s1["step"] == "AWAITING_BOX_NAME"
            s2 = client.post("/api/chat/message", json={"text": "SKIP", "is_quick_reply": True}).json()
            assert s2["step"] == "AWAITING_BOX_ID"
            s3 = client.post("/api/chat/message", json={"text": "SKIP", "is_quick_reply": True}).json()
            assert s3["step"] == "AWAITING_DESTINATION"
            client.post("/api/chat/message", json={"text": "CANCEL_FLOW", "is_quick_reply": True})

            # 7. Hazard upload, simulate & resolve
            with open(SAMPLE_IMG, "rb") as f:
                hz = client.post(
                    "/api/hazards/upload",
                    data={"title": "عائق اختباري", "location": "ممر A"},
                    files={"file": ("obstacle_cable.jpg", f, "image/jpeg")},
                )
            assert hz.status_code == 200
            hz_id = hz.json()["id"]

            sim_hz = client.post("/api/hazards/simulate")
            assert sim_hz.status_code == 200

            res_hz = client.post(f"/api/hazards/{hz_id}/resolve")
            assert res_hz.status_code == 200
            assert res_hz.json()["status"] == "RESOLVED"

            # 8. E-STOP & Reset
            es = client.post("/api/robot/estop").json()
            assert es["telemetry"]["e_stop_active"] is True
            rs = client.post("/api/robot/reset-estop").json()
            assert rs["telemetry"]["e_stop_active"] is False

    print("ALL_E2E_TESTS_PASSED")


if __name__ == "__main__":
    run_all_tests()
