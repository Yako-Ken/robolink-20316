const BASE = "http://127.0.0.1:8787";
const WS_BASE = "ws://127.0.0.1:8787";

function assert(cond, msg) {
  if (!cond) throw new Error("ASSERTION FAILED: " + msg);
}

async function req(path, opts = {}) {
  const res = await fetch(`${BASE}${path}`, {
    headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
    ...opts,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, headers: res.headers, text, json };
}

async function run() {
  console.log("1. Testing Static Assets & QR Generator...");
  const home = await req("/");
  assert(home.status === 200 && home.text.includes("RoboLink 20316"), "Home HTML failed");

  const qr = await req("/api/qr/generate?code=SECTION_A");
  assert(qr.status === 200 && qr.text.includes("<svg") && qr.text.includes("SECTION_A"), "QR SVG failed");

  console.log("2. Testing Auth (Register, Login, Duplicate, Bad Password)...");
  const reg = await req("/api/auth/register", {
    method: "POST",
    body: JSON.stringify({ username: "stress_user", full_name: "Stress Tester", password: "123", role: "worker" }),
  });
  assert(reg.status === 200 || reg.status === 400, "Register failed");
  const dup = await req("/api/auth/register", {
    method: "POST",
    body: JSON.stringify({ username: "stress_user", full_name: "Dup", password: "123" }),
  });
  assert(dup.status === 400, "Duplicate user should return 400");
  const badLogin = await req("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ username: "stress_user", password: "wrong" }),
  });
  assert(badLogin.status === 401, "Wrong password should return 401");
  const okLogin = await req("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ username: "stress_user", password: "123" }),
  });
  assert(okLogin.status === 200 && okLogin.json.user.username === "stress_user", "Valid login failed");

  console.log("3. Testing Concurrent Markers CRUD (10 parallel markers)...");
  const markerCreates = await Promise.all(
    Array.from({ length: 10 }, (_, i) =>
      req("/api/markers", {
        method: "POST",
        body: JSON.stringify({ code: `SECTION_S${i}`, category: "SECTION", label: `سكشن S${i}` }),
      })
    )
  );
  assert(markerCreates.every((r) => r.status === 200), "Concurrent marker creation failed");
  const moved = await req(`/api/markers/${markerCreates[0].json.id}`, {
    method: "PATCH",
    body: JSON.stringify({ x: 33.5, y: 44.5 }),
  });
  assert(moved.status === 200 && moved.json.x === 33.5, "Marker move failed");

  console.log("4. Testing WebSockets (1 Robot + 5 Concurrent Clients)...");
  const robotWs = new WebSocket(`${WS_BASE}/ws/robot`);
  const robotMsgs = [];
  await new Promise((resolve, reject) => {
    robotWs.onopen = resolve;
    robotWs.onerror = reject;
  });
  robotWs.onmessage = (ev) => robotMsgs.push(JSON.parse(ev.data));

  const clients = await Promise.all(
    Array.from({ length: 5 }, () => {
      return new Promise((resolve, reject) => {
        const ws = new WebSocket(`${WS_BASE}/ws/client`);
        ws.msgs = [];
        ws.onmessage = (ev) => ws.msgs.push(JSON.parse(ev.data));
        ws.onopen = () => resolve(ws);
        ws.onerror = reject;
      });
    })
  );

  robotWs.send(JSON.stringify({ type: "HEARTBEAT", battery: 90, x: 22, y: 22, zone: "Section A", state: "IDLE" }));
  await new Promise((r) => setTimeout(r, 300));
  const tel = await req("/api/robot/telemetry");
  assert(tel.json.connected === true && tel.json.battery === 90, "Telemetry not updated");
  assert(clients.every((c) => c.msgs.length >= 1), "Not all 5 WS clients received broadcasts");

  console.log("5. Testing Hybrid Chat Flow & 10-Mission Queue Stress...");
  await req("/api/chat/reset", { method: "POST" });
  const c1 = await req("/api/chat/message", { method: "POST", body: JSON.stringify({ text: "START_REQUEST" }) });
  assert(c1.json.step === "AWAITING_SECTION", "Step should be AWAITING_SECTION");
  const c2 = await req("/api/chat/message", { method: "POST", body: JSON.stringify({ text: "A" }) });
  assert(c2.json.step === "AWAITING_BOX_NAME", "Step should be AWAITING_BOX_NAME");
  const c3 = await req("/api/chat/message", { method: "POST", body: JSON.stringify({ text: "كابلات" }) });
  assert(c3.json.step === "AWAITING_BOX_ID", "Step should be AWAITING_BOX_ID");
  const c4 = await req("/api/chat/message", { method: "POST", body: JSON.stringify({ text: "5" }) });
  assert(c4.json.step === "AWAITING_DESTINATION", "Step should be AWAITING_DESTINATION");
  const c5 = await req("/api/chat/message", { method: "POST", body: JSON.stringify({ text: "خط الإنتاج 1" }) });
  assert(c5.json.step === "IDLE", "Step should return to IDLE");

  await new Promise((r) => setTimeout(r, 200));
  const fetchCmd = robotMsgs.find((m) => m.type === "FETCH_BOX");
  assert(fetchCmd && fetchCmd.section === "A" && fetchCmd.box_id === "5", "Robot did not receive FETCH_BOX");

  const queuedBurst = await Promise.all(
    Array.from({ length: 10 }, (_, i) =>
      req("/api/missions", {
        method: "POST",
        body: JSON.stringify({ section: "B", box_name: `Box${i}`, box_id: String(i + 10), destination: "خط الإنتاج 2" }),
      })
    )
  );
  assert(queuedBurst.every((r) => r.status === 200 && r.json.dispatched === false), "Busy robot should queue concurrent missions");

  robotWs.send(JSON.stringify({ type: "MISSION_STATUS", mission_id: fetchCmd.mission_id, status: "WAITING_FOR_LOAD" }));
  await new Promise((r) => setTimeout(r, 150));
  const conf = await req(`/api/missions/${fetchCmd.mission_id}/confirm-load`, { method: "POST" });
  assert(conf.status === 200, "Confirm load failed");
  robotWs.send(JSON.stringify({ type: "MISSION_STATUS", mission_id: fetchCmd.mission_id, status: "DELIVERED" }));
  await new Promise((r) => setTimeout(r, 250));
  const fetchCount = robotMsgs.filter((m) => m.type === "FETCH_BOX").length;
  assert(fetchCount >= 2, "Next queued mission did not auto-dispatch after delivery");

  console.log("6. Testing Multipart Hazard Image Upload & Binary Serving...");
  const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 0xff, 0xd9]);
  const form = new FormData();
  form.append("title", "عائق اختبار الضغط");
  form.append("location", "ممر B");
  form.append("file", new Blob([fakeJpeg], { type: "image/jpeg" }), "test.jpg");
  const upRes = await fetch(`${BASE}/api/hazards/upload`, { method: "POST", body: form });
  assert(upRes.status === 200, "Hazard upload failed");
  const hz = await upRes.json();
  const imgFetch = await fetch(`${BASE}${hz.image_url}`);
  assert(imgFetch.status === 200, "Hazard image fetch failed");
  const imgBuf = new Uint8Array(await imgFetch.arrayBuffer());
  assert(imgBuf.length === fakeJpeg.length, "Uploaded image size mismatch");
  const resHz = await req(`/api/hazards/${hz.id}/resolve`, { method: "POST" });
  assert(resHz.status === 200 && resHz.json.status === "RESOLVED", "Hazard resolve failed");

  console.log("7. Testing E-STOP & Low Battery Protection...");
  const es = await req("/api/robot/estop", { method: "POST" });
  assert(es.status === 200 && es.json.telemetry.e_stop_active === true, "E-STOP failed");
  await req("/api/robot/reset-estop", { method: "POST" });
  robotWs.send(JSON.stringify({ type: "HEARTBEAT", battery: 10, x: 22, y: 22, zone: "Section A", state: "IDLE" }));
  await new Promise((r) => setTimeout(r, 150));
  const lowBat = await req("/api/missions", {
    method: "POST",
    body: JSON.stringify({ section: "A", box_id: "99", destination: "خط الإنتاج 1" }),
  });
  assert(lowBat.json.dispatched === false && lowBat.json.message.includes("منخفضة"), "Low battery check failed");

  console.log("8. Running 50 Concurrent API Burst Stress Test...");
  const burst = await Promise.all(
    Array.from({ length: 50 }, (_, i) =>
      i % 2 === 0
        ? req("/api/robot/telemetry")
        : req("/api/robot/teleop", { method: "POST", body: JSON.stringify({ direction: "FORWARD", speed: 70 }) })
    )
  );
  assert(burst.every((r) => r.status === 200), "50-request burst had failures");

  // Cleanup test markers & close sockets
  for (const m of markerCreates) {
    await req(`/api/markers/${m.json.id}`, { method: "DELETE" });
  }
  robotWs.close();
  clients.forEach((c) => c.close());

  console.log("ALL_CLOUDFLARE_WORKER_STRESS_TESTS_PASSED");
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
