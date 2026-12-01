import { DurableObject } from "cloudflare:workers";
import QRCode from "qrcode-svg";

const HEARTBEAT_TIMEOUT_MS = 5000;
const MIN_SAFE_BATTERY = 20;

const MAIN_MENU_REPLIES = [
  { label: "📦 طلب كرتونة من المخزن", value: "START_REQUEST", variant: "primary" },
  { label: "🔋 فحص حالة الروبوت", value: "CHECK_STATUS", variant: "default" },
  { label: "🚨 عرض المفقودات والعوائق", value: "VIEW_HAZARDS", variant: "default" },
];

export class RoboLinkHub extends DurableObject {
  private sql: SqlStorage;
  private connected = false;
  private robotState = "OFFLINE";
  private battery = 0;
  private x = 10.0;
  private y = 85.0;
  private currentZone = "Docking Station";
  private activeMissionId: number | null = null;
  private eStopActive = false;
  private speed = 60;
  private lastHeartbeat: number | null = null;

  constructor(ctx: DurableObjectState, env: any) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.initSchema();
  }

  private initSchema() {
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT UNIQUE NOT NULL,
        full_name TEXT NOT NULL,
        role TEXT DEFAULT 'worker',
        hashed_password TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS missions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        section TEXT NOT NULL,
        box_name TEXT DEFAULT 'صندوق',
        box_id TEXT NOT NULL,
        destination TEXT NOT NULL,
        status TEXT DEFAULT 'QUEUED',
        failure_reason TEXT,
        requested_by TEXT DEFAULT 'operator',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS hazards (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        location TEXT NOT NULL,
        image_url TEXT NOT NULL,
        image_data BLOB,
        content_type TEXT DEFAULT 'image/jpeg',
        status TEXT DEFAULT 'NEW',
        created_at TEXT NOT NULL,
        resolved_at TEXT
      );
      CREATE TABLE IF NOT EXISTS chat_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        sender TEXT NOT NULL,
        text TEXT NOT NULL,
        card_type TEXT,
        card_data_json TEXT,
        quick_replies_json TEXT,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS chat_session_states (
        session_key TEXT PRIMARY KEY,
        step TEXT DEFAULT 'IDLE',
        draft_section TEXT,
        draft_box_name TEXT,
        draft_box_id TEXT,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS warehouse_markers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        code TEXT UNIQUE NOT NULL,
        category TEXT NOT NULL,
        label TEXT NOT NULL,
        x REAL DEFAULT 50.0,
        y REAL DEFAULT 50.0,
        created_at TEXT NOT NULL
      );
    `);
  }

  private now(): string {
    return new Date().toISOString();
  }

  private json(data: unknown, status = 200): Response {
    return new Response(JSON.stringify(data), {
      status,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
      },
    });
  }

  private async hashPassword(password: string): Promise<string> {
    const data = new TextEncoder().encode(password + ":robolink-20316");
    const digest = await crypto.subtle.digest("SHA-256", data);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }

  private getTelemetry() {
    const queuedRow = this.sql
      .exec<{ cnt: number }>("SELECT COUNT(*) as cnt FROM missions WHERE status = 'QUEUED'")
      .one();
    const age = this.lastHeartbeat ? Number(((Date.now() - this.lastHeartbeat) / 1000).toFixed(2)) : null;
    return {
      connected: this.connected,
      state: this.robotState,
      battery: this.battery,
      x: this.x,
      y: this.y,
      current_zone: this.currentZone,
      active_mission_id: this.activeMissionId,
      queued_count: queuedRow?.cnt ?? 0,
      e_stop_active: this.eStopActive,
      speed: this.speed,
      last_heartbeat_age_sec: age,
    };
  }

  private broadcastToClients(event: string, data: unknown) {
    const msg = JSON.stringify({ event, data });
    for (const ws of this.ctx.getWebSockets("client")) {
      try {
        ws.send(msg);
      } catch {
      }
    }
  }

  private sendToRobot(payload: unknown): boolean {
    const robots = this.ctx.getWebSockets("robot");
    if (!this.connected || robots.length === 0) return false;
    try {
      robots[0].send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  private serializeMsg(row: Record<string, unknown>) {
    return {
      id: row.id,
      sender: row.sender,
      text: row.text,
      card_type: row.card_type || null,
      card_data: row.card_data_json ? JSON.parse(String(row.card_data_json)) : null,
      quick_replies: row.quick_replies_json ? JSON.parse(String(row.quick_replies_json)) : [],
      created_at: row.created_at,
    };
  }

  private pushBotChat(
    text: string,
    cardType: string | null = null,
    cardData: unknown = null,
    quickReplies: unknown[] = []
  ) {
    const createdAt = this.now();
    const res = this.sql.exec(
      `INSERT INTO chat_messages (sender, text, card_type, card_data_json, quick_replies_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?) RETURNING *`,
      "bot",
      text,
      cardType,
      cardData ? JSON.stringify(cardData) : null,
      quickReplies.length ? JSON.stringify(quickReplies) : null,
      createdAt
    );
    const msg = this.serializeMsg(res.one());
    this.broadcastToClients("chat_message", msg);
    return msg;
  }

  private ensureWelcome() {
    const msgs = this.sql.exec("SELECT * FROM chat_messages ORDER BY id ASC").toArray();
    if (msgs.length === 0) {
      const createdAt = this.now();
      const inserted = this.sql.exec(
        `INSERT INTO chat_messages (sender, text, quick_replies_json, created_at)
         VALUES (?, ?, ?, ?) RETURNING *`,
        "bot",
        "أهلاً بك في منصة RoboLink (Group 20316) 🤖\nأنا مساعدك الذكي للتحكم بروبوت المستودع. ماذا تريد أن تفعل الآن؟",
        JSON.stringify(MAIN_MENU_REPLIES),
        createdAt
      );
      return [inserted.one()];
    }
    return msgs;
  }

  private getSession() {
    const rows = this.sql
      .exec("SELECT * FROM chat_session_states WHERE session_key = 'default'")
      .toArray();
    if (rows.length === 0) {
      const now = this.now();
      this.sql.exec(
        "INSERT INTO chat_session_states (session_key, step, updated_at) VALUES ('default', 'IDLE', ?)",
        now
      );
      return { session_key: "default", step: "IDLE", draft_section: null, draft_box_name: null, draft_box_id: null };
    }
    return rows[0] as {
      session_key: string;
      step: string;
      draft_section: string | null;
      draft_box_name: string | null;
      draft_box_id: string | null;
    };
  }

  private getInputConfig(step: string) {
    if (step === "AWAITING_SECTION") {
      return { allow_text: true, input_type: "text", placeholder: "اكتب السكشن (مثال: A) أو اضغط تخطي..." };
    }
    if (step === "AWAITING_BOX_NAME") {
      return { allow_text: true, input_type: "text", placeholder: "اكتب اسم الصندوق (اختياري) أو اضغط تخطي..." };
    }
    if (step === "AWAITING_BOX_ID") {
      return { allow_text: true, input_type: "text", placeholder: "اكتب رقم الصندوق (اختياري) أو اضغط تخطي..." };
    }
    if (step === "AWAITING_DESTINATION") {
      return { allow_text: true, input_type: "text", placeholder: "اكتب أو اختر خط الإنتاج (مثال: خط الإنتاج 1)..." };
    }
    return { allow_text: true, input_type: "text", placeholder: "اكتب هنا أو اضغط لعرض الأوامر والاختيارات..." };
  }

  private dispatchMission(mission: Record<string, unknown>): { ok: boolean; msg: string } {
    const id = Number(mission.id);
    if (this.eStopActive) {
      return { ok: false, msg: "🛑 الروبوت متوقف حالياً بسبب زر الطوارئ (E-STOP). تم وضع المهمة في الطابور." };
    }
    if (!this.connected) {
      return { ok: false, msg: "🔴 الروبوت غير متصل حالياً (OFFLINE). تم حفظ المهمة في الطابور وستبدأ فور الاتصال." };
    }
    if (this.battery < MIN_SAFE_BATTERY) {
      this.sql.exec(
        "UPDATE missions SET status = 'FAILED', failure_reason = ?, updated_at = ? WHERE id = ?",
        `LOW_BATTERY (${this.battery}%)`,
        this.now(),
        id
      );
      return {
        ok: false,
        msg: `🪫 تم رفض المهمة: بطارية الروبوت منخفضة (${this.battery}%) وأقل من الحد الآمن (${MIN_SAFE_BATTERY}%).`,
      };
    }
    if (this.activeMissionId !== null || this.robotState !== "IDLE") {
      const cnt = this.sql.exec<{ cnt: number }>("SELECT COUNT(*) as cnt FROM missions WHERE status = 'QUEUED'").one();
      return {
        ok: false,
        msg: `⏳ الروبوت مشغول حالياً بمهمة أخرى. تم إدراج طلبك في طابور الانتظار (الترتيب #${cnt?.cnt ?? 1}).`,
      };
    }

    this.activeMissionId = id;
    this.robotState = "MOVING_TO_PICKUP";
    this.sql.exec("UPDATE missions SET status = 'MOVING_TO_PICKUP', updated_at = ? WHERE id = ?", this.now(), id);
    const updated = this.sql.exec("SELECT * FROM missions WHERE id = ?", id).one();

    const sent = this.sendToRobot({
      type: "FETCH_BOX",
      mission_id: id,
      section: updated.section,
      box_name: updated.box_name,
      box_id: updated.box_id,
      destination: updated.destination,
    });

    if (!sent) {
      this.sql.exec("UPDATE missions SET status = 'QUEUED', updated_at = ? WHERE id = ?", this.now(), id);
      this.activeMissionId = null;
      this.connected = false;
      this.robotState = "OFFLINE";
      return { ok: false, msg: "🔴 تعذر إرسال الأمر للروبوت لعدم استقرار الاتصال. تم حفظ المهمة في الطابور." };
    }

    this.broadcastToClients("telemetry", this.getTelemetry());
    this.broadcastToClients("mission_update", updated);
    return {
      ok: true,
      msg: `🚀 تم إطلاق المهمة #${id}: الروبوت يتحرك الآن إلى سكشن ${updated.section} لجلب صندوق (${updated.box_name} #${updated.box_id}) إلى ${updated.destination}.`,
    };
  }

  private tryDispatchNext() {
    if (!this.connected || this.eStopActive || this.robotState !== "IDLE" || this.activeMissionId !== null) return;
    const rows = this.sql.exec("SELECT * FROM missions WHERE status = 'QUEUED' ORDER BY id ASC LIMIT 1").toArray();
    if (rows.length > 0) {
      const res = this.dispatchMission(rows[0]);
      if (res.ok) {
        const updated = this.sql.exec("SELECT * FROM missions WHERE id = ?", rows[0].id).one();
        this.pushBotChat(res.msg, "mission_progress", updated, []);
      }
    }
  }

  async alarm() {
    if (this.connected && this.lastHeartbeat && Date.now() - this.lastHeartbeat > HEARTBEAT_TIMEOUT_MS) {
      this.connected = false;
      this.robotState = "OFFLINE";
      for (const ws of this.ctx.getWebSockets("robot")) {
        try {
          ws.close(1000, "Heartbeat timeout");
        } catch {
        }
      }
      this.broadcastToClients("telemetry", this.getTelemetry());
      this.pushBotChat("🔴 تنبيه أمان: انقطع اتصال الواي فاي (Heartbeat Timeout)! توقفت حركة الروبوت تلقائياً.");
    } else if (this.connected) {
      await this.ctx.storage.setAlarm(Date.now() + 2000);
    }
  }

  async webSocketMessage(ws: WebSocket, rawMessage: string | ArrayBuffer) {
    const tags = this.ctx.getTags(ws);
    if (!tags.includes("robot")) return;

    try {
      const msg = JSON.parse(typeof rawMessage === "string" ? rawMessage : new TextDecoder().decode(rawMessage));
      const mtype = msg.type;

      if (mtype === "HEARTBEAT") {
        this.lastHeartbeat = Date.now();
        await this.ctx.storage.setAlarm(Date.now() + 3000);
        if (typeof msg.battery === "number") this.battery = msg.battery;
        if (typeof msg.x === "number") this.x = msg.x;
        if (typeof msg.y === "number") this.y = msg.y;
        if (msg.zone) this.currentZone = String(msg.zone);
        if (!this.eStopActive && msg.state) this.robotState = String(msg.state);
        this.broadcastToClients("telemetry", this.getTelemetry());
      } else if (mtype === "MISSION_STATUS") {
        const mId = Number(msg.mission_id);
        const newStatus = String(msg.status);
        const reason = msg.reason ? String(msg.reason) : null;
        const rows = this.sql.exec("SELECT * FROM missions WHERE id = ?", mId).toArray();
        if (rows.length > 0) {
          this.sql.exec(
            "UPDATE missions SET status = ?, failure_reason = COALESCE(?, failure_reason), updated_at = ? WHERE id = ?",
            newStatus,
            reason,
            this.now(),
            mId
          );
          const updated = this.sql.exec("SELECT * FROM missions WHERE id = ?", mId).one();
          if (!this.eStopActive) this.robotState = newStatus;

          this.broadcastToClients("mission_update", updated);
          this.broadcastToClients("telemetry", this.getTelemetry());

          if (newStatus === "SCANNING_BOX") {
            this.pushBotChat(
              `🔍 الروبوت وصل سكشن ${updated.section} ويقوم الآن بمسح كود كرتونة #${updated.box_id}...`,
              "mission_progress",
              updated
            );
          } else if (newStatus === "WAITING_FOR_LOAD") {
            this.pushBotChat(
              `✅ تم العثور على كرتونة #${updated.box_id}! يرجى وضع الكرتونة على الروبوت ثم الضغط على تأكيد:`,
              "mission_progress",
              updated,
              [{ label: "✅ تم وضع الكرتونة - تحرك للتسليم", value: `CONFIRM_LOAD:${mId}`, variant: "success" }]
            );
          } else if (newStatus === "DELIVERED") {
            this.activeMissionId = null;
            this.robotState = "IDLE";
            this.broadcastToClients("telemetry", this.getTelemetry());
            this.pushBotChat(
              `🎉 تم تسليم كرتونة #${updated.box_id} بنجاح في (${updated.destination})! الروبوت عاد لوضع الاستعداد.`,
              "mission_progress",
              updated
            );
            this.tryDispatchNext();
          } else if (newStatus === "FAILED") {
            this.activeMissionId = null;
            this.robotState = "IDLE";
            this.broadcastToClients("telemetry", this.getTelemetry());
            this.pushBotChat(
              `❌ فشلت المهمة #${mId}: ${reason || "تعذر إتمام المهمة"}`,
              "mission_progress",
              updated
            );
            this.tryDispatchNext();
          }
        }
      } else if (mtype === "OBSTACLE_BLOCKED") {
        if (!this.eStopActive) this.robotState = "BLOCKED";
        this.broadcastToClients("telemetry", this.getTelemetry());
      } else if (mtype === "OBSTACLE_CLEARED") {
        if (!this.eStopActive) this.robotState = String(msg.resume_state || "IDLE");
        this.broadcastToClients("telemetry", this.getTelemetry());
        this.pushBotChat("🟢 العائق تحرك من المسار تلقائياً، الروبوت يستأنف حركته الآن.");
      }
    } catch {
    }
  }

  async webSocketClose(ws: WebSocket) {
    const tags = this.ctx.getTags(ws);
    if (tags.includes("robot")) {
      const remaining = this.ctx.getWebSockets("robot").filter((s) => s !== ws);
      if (remaining.length === 0) {
        const wasConnected = this.connected;
        this.connected = false;
        this.robotState = "OFFLINE";
        this.broadcastToClients("telemetry", this.getTelemetry());
        if (wasConnected) {
          this.pushBotChat("🔴 تنبيه أمان: أغلق الروبوت الاتصال! توقفت حركة الروبوت تلقائياً لحماية الموقع.");
        }
      }
    }
  }

  async fetch(request: Request): Promise<Response> {
    if (request.method === "OPTIONS") {
      return this.json({ ok: true });
    }

    const url = new URL(request.url);
    const path = url.pathname;

    if (path === "/ws/client" || path === "/ws/robot") {
      if (request.headers.get("Upgrade") !== "websocket") {
        return new Response("Expected WebSocket", { status: 426 });
      }
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      const roleTag = path === "/ws/robot" ? "robot" : "client";
      this.ctx.acceptWebSocket(server, [roleTag]);

      if (roleTag === "robot") {
        this.connected = true;
        this.lastHeartbeat = Date.now();
        if (!this.eStopActive) this.robotState = "IDLE";
        await this.ctx.storage.setAlarm(Date.now() + 3000);
        this.broadcastToClients("telemetry", this.getTelemetry());
        this.pushBotChat("🟢 تم اتصال الروبوت بالمنصة بنجاح وهو الآن في وضع الاستعداد (IDLE).");
        this.tryDispatchNext();
      } else {
        server.send(JSON.stringify({ event: "telemetry", data: this.getTelemetry() }));
      }
      return new Response(null, { status: 101, webSocket: client });
    }

    if (path === "/api/auth/register" && request.method === "POST") {
      const body = (await request.json()) as { username: string; full_name: string; password: string; role?: string };
      const exists = this.sql.exec("SELECT id FROM users WHERE username = ?", body.username).toArray();
      if (exists.length > 0) return this.json({ detail: "اسم المستخدم مسجل بالفعل" }, 400);
      const hashed = await this.hashPassword(body.password);
      const user = this.sql
        .exec(
          "INSERT INTO users (username, full_name, role, hashed_password, created_at) VALUES (?, ?, ?, ?, ?) RETURNING id, username, full_name, role",
          body.username,
          body.full_name,
          body.role || "worker",
          hashed,
          this.now()
        )
        .one();
      return this.json({ access_token: `token-${user.id}`, token_type: "bearer", user });
    }

    if (path === "/api/auth/login" && request.method === "POST") {
      const body = (await request.json()) as { username: string; password: string };
      const rows = this.sql.exec("SELECT * FROM users WHERE username = ?", body.username).toArray();
      if (rows.length === 0) return this.json({ detail: "اسم المستخدم أو كلمة المرور غير صحيحة" }, 401);
      const user = rows[0];
      const hashed = await this.hashPassword(body.password);
      if (hashed !== user.hashed_password) return this.json({ detail: "اسم المستخدم أو كلمة المرور غير صحيحة" }, 401);
      return this.json({
        access_token: `token-${user.id}`,
        token_type: "bearer",
        user: { id: user.id, username: user.username, full_name: user.full_name, role: user.role },
      });
    }

    if (path === "/api/chat/history" && request.method === "GET") {
      const msgs = this.ensureWelcome().map((m) => this.serializeMsg(m));
      const session = this.getSession();
      const lastMsg = msgs[msgs.length - 1];
      let qr = lastMsg?.quick_replies || [];
      if (qr.length === 0 && session.step === "IDLE") qr = MAIN_MENU_REPLIES;
      return this.json({
        messages: msgs,
        step: session.step,
        input_config: this.getInputConfig(session.step),
        quick_replies: qr,
      });
    }

    if (path === "/api/chat/reset" && request.method === "POST") {
      this.sql.exec("DELETE FROM chat_messages");
      this.sql.exec(
        "UPDATE chat_session_states SET step = 'IDLE', draft_section = NULL, draft_box_name = NULL, draft_box_id = NULL, updated_at = ? WHERE session_key = 'default'",
        this.now()
      );
      const msgs = this.ensureWelcome().map((m) => this.serializeMsg(m));
      return this.json({
        messages: msgs,
        step: "IDLE",
        input_config: this.getInputConfig("IDLE"),
        quick_replies: msgs[0].quick_replies,
      });
    }

    if (path === "/api/chat/message" && request.method === "POST") {
      const body = (await request.json()) as { text: string; username?: string };
      const text = (body.text || "").trim();
      const username = body.username || "operator";
      const session = this.getSession();

      const displayMap: Record<string, string> = {
        START_REQUEST: "📦 طلب كرتونة من المخزن",
        CHECK_STATUS: "🔋 فحص حالة الروبوت",
        VIEW_HAZARDS: "🚨 عرض المفقودات والعوائق",
        CANCEL_FLOW: "❌ إلغاء الطلب",
        RESUME_ESTOP: "🔄 إعادة تشغيل الروبوت (Resume)",
      };
      let userDisplay = displayMap[text] || text;
      if (text.startsWith("CONFIRM_LOAD:")) userDisplay = "✅ تم وضع الكرتونة على الروبوت";
      else if (text.startsWith("RESOLVE_HAZARD:")) userDisplay = "🧹 تم إزالة العائق";

      const userMsgRow = this.sql
        .exec("INSERT INTO chat_messages (sender, text, created_at) VALUES (?, ?, ?) RETURNING *", "user", userDisplay, this.now())
        .one();

      let botText = "";
      let cardType: string | null = null;
      let cardData: unknown = null;
      let quickReplies: unknown[] = [];

      if (text === "CANCEL_FLOW") {
        this.sql.exec(
          "UPDATE chat_session_states SET step = 'IDLE', draft_section = NULL, draft_box_name = NULL, draft_box_id = NULL, updated_at = ? WHERE session_key = 'default'",
          this.now()
        );
        botText = "تم إلغاء الخطوة الحالية. كيف أقدر أساعدك الآن؟";
        quickReplies = MAIN_MENU_REPLIES;
      } else if (text === "RESUME_ESTOP") {
        this.eStopActive = false;
        this.robotState = this.connected ? "IDLE" : "OFFLINE";
        this.sendToRobot({ type: "RESET_ESTOP" });
        this.broadcastToClients("telemetry", this.getTelemetry());
        this.tryDispatchNext();
        this.sql.exec("UPDATE chat_session_states SET step = 'IDLE', updated_at = ? WHERE session_key = 'default'", this.now());
        botText = "✅ تم إعادة تفعيل الروبوت بنجاح وهو جاهز لاستقبال المهام.";
        quickReplies = MAIN_MENU_REPLIES;
      } else if (text.startsWith("CONFIRM_LOAD:")) {
        const mId = Number(text.split(":")[1]);
        const rows = this.sql.exec("SELECT * FROM missions WHERE id = ?", mId).toArray();
        if (rows.length > 0 && rows[0].status === "WAITING_FOR_LOAD") {
          this.sql.exec("UPDATE missions SET status = 'MOVING_TO_DELIVERY', updated_at = ? WHERE id = ?", this.now(), mId);
          this.robotState = "MOVING_TO_DELIVERY";
          this.sendToRobot({ type: "LOAD_CONFIRMED", mission_id: mId });
          const updated = this.sql.exec("SELECT * FROM missions WHERE id = ?", mId).one();
          this.broadcastToClients("telemetry", this.getTelemetry());
          this.broadcastToClients("mission_update", updated);
          botText = `🚀 ممتاز! تم تأكيد تحميل كرتونة #${updated.box_id}. الروبوت في طريقه الآن إلى ${updated.destination}.`;
          cardType = "mission_progress";
          cardData = updated;
        } else {
          botText = "⚠️ هذه المهمة ليست في مرحلة انتظار التحميل حالياً.";
          quickReplies = MAIN_MENU_REPLIES;
        }
      } else if (text.startsWith("RESOLVE_HAZARD:")) {
        const hId = Number(text.split(":")[1]);
        const rows = this.sql.exec("SELECT * FROM hazards WHERE id = ?", hId).toArray();
        if (rows.length > 0) {
          this.sql.exec("UPDATE hazards SET status = 'RESOLVED', resolved_at = ? WHERE id = ?", this.now(), hId);
          this.sendToRobot({ type: "HAZARD_RESOLVED", hazard_id: hId });
          this.broadcastToClients("hazard_update", { id: hId, status: "RESOLVED" });
          botText = `🧹 شكراً لك! تم تسجيل إزالة العائق #${hId}، وتم إرسال إشارة للروبوت لاستئناف الحركة.`;
        } else {
          botText = "⚠️ لم يتم العثور على البلاغ المحدد.";
        }
        quickReplies = MAIN_MENU_REPLIES;
      } else if (text === "START_REQUEST") {
        this.sql.exec(
          "UPDATE chat_session_states SET step = 'AWAITING_SECTION', draft_section = NULL, draft_box_name = NULL, draft_box_id = NULL, updated_at = ? WHERE session_key = 'default'",
          this.now()
        );
        botText = "تمام! 📦 اكتب **السكشن** المطلوب (أو اختر من الأقسام المضافة / تخطي):";
        const secs = this.sql.exec("SELECT * FROM warehouse_markers WHERE category = 'SECTION'").toArray();
        quickReplies = [
          ...secs.map((m) => ({
            label: String(m.label),
            value: String(m.code).startsWith("SECTION_") ? String(m.code).slice(8) : String(m.label),
            variant: "primary",
          })),
          { label: "⏭️ تخطي (غير محدد)", value: "SKIP", variant: "default" },
          { label: "❌ إلغاء", value: "CANCEL_FLOW", variant: "danger" },
        ];
      } else if (text === "CHECK_STATUS") {
        const tel = this.getTelemetry();
        const statusLabel = tel.connected && !tel.e_stop_active ? "متصل وجاهز 🟢" : tel.e_stop_active ? "متوقف للطوارئ 🛑" : "غير متصل 🔴";
        botText = `📊 **تقرير حالة الروبوت اللحظية:**\n• الاتصال: ${statusLabel}\n• الحالة الحالية: ${tel.state}\n• البطارية: 🔋 ${tel.battery}%\n• الموقع الحالي: ${tel.current_zone}\n• مهام في الطابور: ${tel.queued_count}`;
        cardType = "status";
        cardData = tel;
        quickReplies = MAIN_MENU_REPLIES;
      } else if (text === "VIEW_HAZARDS") {
        const openHazards = this.sql.exec("SELECT id, title, location, image_url, status, created_at FROM hazards WHERE status = 'NEW' ORDER BY id DESC").toArray();
        if (openHazards.length === 0) {
          botText = "✅ لا توجد عوائق أو مفقودات مسجلة حالياً! الممرات سالكة تماماً.";
          quickReplies = MAIN_MENU_REPLIES;
        } else {
          const latest = openHazards[0];
          botText = `🚨 يوجد **${openHazards.length}** عائق/مفقودات بانتظار الإزالة. إليك أحدث بلاغ تم رصده في (${latest.location}):`;
          cardType = "hazard";
          cardData = latest;
          quickReplies = [
            { label: "🧹 تم إزالة العائق", value: `RESOLVE_HAZARD:${latest.id}`, variant: "success" },
            { label: "📦 طلب كرتونة", value: "START_REQUEST", variant: "primary" },
          ];
        }
      } else if (session.step === "AWAITING_SECTION") {
        let sec = text === "SKIP" ? "عام" : text.replace(/^(سكشن|section)\s*/i, "").trim();
        if (sec.length <= 2) sec = sec.toUpperCase();
        sec = sec || "عام";
        this.sql.exec("UPDATE chat_session_states SET step = 'AWAITING_BOX_NAME', draft_section = ?, updated_at = ? WHERE session_key = 'default'", sec, this.now());
        botText = `تمام، تم تحديد السكشن: **${sec}** ✅.\nاكتب الآن **اسم الصندوق** (اختياري، أو اختر من المواد المضافة / تخطي):`;
        const boxes = this.sql.exec("SELECT * FROM warehouse_markers WHERE category = 'BOX'").toArray();
        quickReplies = [
          ...boxes.map((m) => ({ label: String(m.label), value: String(m.label), variant: "primary" })),
          { label: "⏭️ تخطي", value: "SKIP", variant: "default" },
          { label: "❌ إلغاء", value: "CANCEL_FLOW", variant: "danger" },
        ];
      } else if (session.step === "AWAITING_BOX_NAME") {
        const boxName = text === "SKIP" ? "صندوق" : text;
        this.sql.exec("UPDATE chat_session_states SET step = 'AWAITING_BOX_ID', draft_box_name = ?, updated_at = ? WHERE session_key = 'default'", boxName, this.now());
        botText = `ممتاز! (**${boxName}** — سكشن **${session.draft_section}**) ✅.\nاكتب الآن **رقم الصندوق** (اختياري، أو اضغط تخطي):`;
        const boxes = this.sql.exec("SELECT * FROM warehouse_markers WHERE category = 'BOX'").toArray();
        quickReplies = [
          ...boxes.map((m) => ({
            label: `#${String(m.code).replace(/^BOX_/, "")}`,
            value: String(m.code).replace(/^BOX_/, ""),
            variant: "primary",
          })),
          { label: "⏭️ تخطي", value: "SKIP", variant: "default" },
          { label: "❌ إلغاء", value: "CANCEL_FLOW", variant: "danger" },
        ];
      } else if (session.step === "AWAITING_BOX_ID") {
        const boxId = text === "SKIP" ? "—" : text;
        this.sql.exec("UPDATE chat_session_states SET step = 'AWAITING_DESTINATION', draft_box_id = ?, updated_at = ? WHERE session_key = 'default'", boxId, this.now());
        botText = `تمام! (**${session.draft_box_name} #${boxId}** في سكشن **${session.draft_section}**).\nأين تريد استلامه؟ (اكتب اسم المكان أو اختر من الخطوط المضافة):`;
        const lines = this.sql.exec("SELECT * FROM warehouse_markers WHERE category = 'LINE'").toArray();
        quickReplies = [
          ...lines.map((m) => ({ label: `🏭 ${m.label}`, value: String(m.label), variant: "primary" })),
          { label: "❌ إلغاء", value: "CANCEL_FLOW", variant: "danger" },
        ];
      } else if (session.step === "AWAITING_DESTINATION") {
        let dest = text;
        if (["1", "خط 1", "line 1", "Line 1"].includes(dest)) dest = "خط الإنتاج 1";
        else if (["2", "خط 2", "line 2", "Line 2"].includes(dest)) dest = "خط الإنتاج 2";

        const now = this.now();
        const mission = this.sql
          .exec(
            `INSERT INTO missions (section, box_name, box_id, destination, status, requested_by, created_at, updated_at)
             VALUES (?, ?, ?, ?, 'QUEUED', ?, ?, ?) RETURNING *`,
            session.draft_section || "عام",
            session.draft_box_name || "صندوق",
            session.draft_box_id || "—",
            dest,
            username,
            now,
            now
          )
          .one();

        this.sql.exec(
          "UPDATE chat_session_states SET step = 'IDLE', draft_section = NULL, draft_box_name = NULL, draft_box_id = NULL, updated_at = ? WHERE session_key = 'default'",
          now
        );

        const dispatchRes = this.dispatchMission(mission);
        const latestMission = this.sql.exec("SELECT * FROM missions WHERE id = ?", mission.id).one();
        botText = dispatchRes.msg;
        cardType = "mission_progress";
        cardData = latestMission;
        quickReplies = MAIN_MENU_REPLIES;
      } else {
        botText = "اختر إحدى الأوامر الجاهزة من الأزرار أدناه للتحكم بالروبوت 👇";
        quickReplies = MAIN_MENU_REPLIES;
      }

      const botMsgRow = this.sql
        .exec(
          `INSERT INTO chat_messages (sender, text, card_type, card_data_json, quick_replies_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?) RETURNING *`,
          "bot",
          botText,
          cardType,
          cardData ? JSON.stringify(cardData) : null,
          quickReplies.length ? JSON.stringify(quickReplies) : null,
          this.now()
        )
        .one();

      const updatedSession = this.getSession();
      return this.json({
        user_message: this.serializeMsg(userMsgRow),
        bot_message: this.serializeMsg(botMsgRow),
        step: updatedSession.step,
        input_config: this.getInputConfig(updatedSession.step),
        quick_replies: quickReplies,
      });
    }

    if (path === "/api/missions" && request.method === "GET") {
      return this.json(this.sql.exec("SELECT * FROM missions ORDER BY id DESC LIMIT 50").toArray());
    }

    if (path === "/api/missions" && request.method === "POST") {
      const body = (await request.json()) as { section: string; box_name?: string; box_id: string; destination: string; requested_by?: string };
      const now = this.now();
      const mission = this.sql
        .exec(
          `INSERT INTO missions (section, box_name, box_id, destination, status, requested_by, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'QUEUED', ?, ?, ?) RETURNING *`,
          body.section.toUpperCase(),
          body.box_name || "صندوق",
          body.box_id,
          body.destination,
          body.requested_by || "operator",
          now,
          now
        )
        .one();
      const res = this.dispatchMission(mission);
      const updated = this.sql.exec("SELECT * FROM missions WHERE id = ?", mission.id).one();
      return this.json({ dispatched: res.ok, message: res.msg, mission: updated });
    }

    const confirmMatch = path.match(/^\/api\/missions\/(\d+)\/confirm-load$/);
    if (confirmMatch && request.method === "POST") {
      const mId = Number(confirmMatch[1]);
      const rows = this.sql.exec("SELECT * FROM missions WHERE id = ?", mId).toArray();
      if (rows.length === 0) return this.json({ detail: "المهمة غير موجودة" }, 404);
      if (rows[0].status !== "WAITING_FOR_LOAD") return this.json({ detail: "المهمة ليست في انتظار التحميل" }, 400);

      this.sql.exec("UPDATE missions SET status = 'MOVING_TO_DELIVERY', updated_at = ? WHERE id = ?", this.now(), mId);
      this.robotState = "MOVING_TO_DELIVERY";
      this.sendToRobot({ type: "LOAD_CONFIRMED", mission_id: mId });
      const updated = this.sql.exec("SELECT * FROM missions WHERE id = ?", mId).one();
      this.broadcastToClients("telemetry", this.getTelemetry());
      this.broadcastToClients("mission_update", updated);
      this.pushBotChat(
        `🚀 تم تأكيد تحميل كرتونة #${updated.box_id}. جاري التوصيل الآن إلى ${updated.destination}...`,
        "mission_progress",
        updated
      );
      return this.json({ ok: true, mission: updated });
    }

    if (path === "/api/robot/telemetry" && request.method === "GET") {
      return this.json(this.getTelemetry());
    }

    if (path === "/api/robot/estop" && request.method === "POST") {
      this.eStopActive = true;
      this.robotState = "EMERGENCY_STOPPED";
      if (this.activeMissionId !== null) {
        this.sql.exec(
          "UPDATE missions SET status = 'E_STOPPED', failure_reason = 'تم تفعيل زر إيقاف الطوارئ', updated_at = ? WHERE id = ?",
          this.now(),
          this.activeMissionId
        );
        const m = this.sql.exec("SELECT * FROM missions WHERE id = ?", this.activeMissionId).one();
        this.broadcastToClients("mission_update", m);
        this.activeMissionId = null;
      }
      this.sendToRobot({ type: "E_STOP" });
      this.broadcastToClients("telemetry", this.getTelemetry());
      this.pushBotChat(
        "🛑 تم تفعيل إيقاف الطوارئ (E-STOP)! توقفت محركات الروبوت فوراً.",
        null,
        null,
        [{ label: "🔄 إعادة تشغيل الروبوت (Resume)", value: "RESUME_ESTOP", variant: "success" }]
      );
      return this.json({ ok: true, telemetry: this.getTelemetry() });
    }

    if (path === "/api/robot/reset-estop" && request.method === "POST") {
      this.eStopActive = false;
      this.robotState = this.connected ? "IDLE" : "OFFLINE";
      this.sendToRobot({ type: "RESET_ESTOP" });
      this.broadcastToClients("telemetry", this.getTelemetry());
      this.pushBotChat("✅ تم إلغاء وضع الطوارئ. الروبوت جاهز لاستقبال المهام الآن.");
      this.tryDispatchNext();
      return this.json({ ok: true, telemetry: this.getTelemetry() });
    }

    if (path === "/api/robot/teleop" && request.method === "POST") {
      if (this.eStopActive) return this.json({ detail: "الروبوت متوقف للطوارئ (E-STOP)" }, 400);
      const body = (await request.json()) as { direction: string; speed?: number };
      this.speed = body.speed ?? 60;
      const sent = this.sendToRobot({ type: "TELEOP", direction: body.direction, speed: this.speed });
      return this.json({ sent, direction: body.direction, speed: this.speed });
    }

    if (path === "/api/hazards" && request.method === "GET") {
      return this.json(
        this.sql.exec("SELECT id, title, location, image_url, status, created_at, resolved_at FROM hazards ORDER BY id DESC LIMIT 50").toArray()
      );
    }

    if (path === "/api/hazards/upload" && request.method === "POST") {
      const form = await request.formData();
      const file = form.get("file") as File | null;
      if (!file) return this.json({ detail: "الملف مطلوب" }, 400);
      const title = String(form.get("title") || "جسم غريب / عائق على الأرض");
      const location = String(form.get("location") || "ممر المخزن الرئيسي");
      const bytes = new Uint8Array(await file.arrayBuffer());
      const contentType = file.type || "image/jpeg";
      const createdAt = this.now();

      const inserted = this.sql
        .exec(
          "INSERT INTO hazards (title, location, image_url, image_data, content_type, status, created_at) VALUES (?, ?, '', ?, ?, 'NEW', ?) RETURNING id",
          title,
          location,
          bytes,
          contentType,
          createdAt
        )
        .one();
      const hId = Number(inserted.id);
      const imageUrl = `/uploads/${hId}`;
      this.sql.exec("UPDATE hazards SET image_url = ? WHERE id = ?", imageUrl, hId);

      const hazardPayload = {
        id: hId,
        title,
        location,
        image_url: imageUrl,
        status: "NEW",
        created_at: createdAt,
      };
      this.broadcastToClients("hazard_new", hazardPayload);
      this.pushBotChat(
        `🚨 تنبيه من الروبوت: ${title} في (${location})! يرجى المراجعة والإزالة.`,
        "hazard",
        hazardPayload,
        [{ label: "🧹 تم إزالة العائق - استئناف", value: `RESOLVE_HAZARD:${hId}`, variant: "success" }]
      );
      return this.json(hazardPayload);
    }

    const uploadMatch = path.match(/^\/uploads\/(\d+)$/);
    if (uploadMatch && request.method === "GET") {
      const hId = Number(uploadMatch[1]);
      const rows = this.sql.exec("SELECT image_data, content_type FROM hazards WHERE id = ?", hId).toArray();
      if (rows.length === 0 || !rows[0].image_data) {
        return new Response("Not Found", { status: 404 });
      }
      return new Response(rows[0].image_data as ArrayBuffer, {
        headers: {
          "Content-Type": String(rows[0].content_type || "image/jpeg"),
          "Access-Control-Allow-Origin": "*",
        },
      });
    }

    const resolveMatch = path.match(/^\/api\/hazards\/(\d+)\/resolve$/);
    if (resolveMatch && request.method === "POST") {
      const hId = Number(resolveMatch[1]);
      const rows = this.sql.exec("SELECT * FROM hazards WHERE id = ?", hId).toArray();
      if (rows.length === 0) return this.json({ detail: "البلاغ غير موجود" }, 404);
      const resolvedAt = this.now();
      this.sql.exec("UPDATE hazards SET status = 'RESOLVED', resolved_at = ? WHERE id = ?", resolvedAt, hId);
      const updated = this.sql
        .exec("SELECT id, title, location, image_url, status, created_at, resolved_at FROM hazards WHERE id = ?", hId)
        .one();
      this.sendToRobot({ type: "HAZARD_RESOLVED", hazard_id: hId });
      this.broadcastToClients("hazard_update", { id: hId, status: "RESOLVED" });
      this.pushBotChat(`✅ تم تأكيد إزالة العائق #${hId} (${updated.location}). تم إرسال أمر الاستئناف للروبوت.`);
      return this.json(updated);
    }

    if (path === "/api/markers" && request.method === "GET") {
      return this.json(this.sql.exec("SELECT id, code, category, label, x, y FROM warehouse_markers ORDER BY id ASC").toArray());
    }

    if (path === "/api/markers" && request.method === "POST") {
      const body = (await request.json()) as { code: string; category: string; label: string; x?: number; y?: number };
      const cleanCode = body.code.trim().toUpperCase();
      const label = body.label.trim();
      const existing = this.sql.exec("SELECT * FROM warehouse_markers WHERE code = ?", cleanCode).toArray();
      if (existing.length > 0) {
        this.sql.exec("UPDATE warehouse_markers SET label = ?, category = ? WHERE code = ?", label, body.category, cleanCode);
        const updated = this.sql.exec("SELECT id, code, category, label, x, y FROM warehouse_markers WHERE code = ?", cleanCode).one();
        this.broadcastToClients("markers_updated", {});
        return this.json(updated);
      }
      const cntRow = this.sql
        .exec<{ cnt: number }>("SELECT COUNT(*) as cnt FROM warehouse_markers WHERE category = ?", body.category)
        .one();
      const count = cntRow?.cnt ?? 0;
      const dx = body.x ?? Math.min(85.0, 20.0 + (count % 4) * 20.0);
      const dy = body.y ?? (body.category === "SECTION" ? 22.0 : body.category === "LINE" ? 76.0 : 48.0);
      const created = this.sql
        .exec(
          "INSERT INTO warehouse_markers (code, category, label, x, y, created_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id, code, category, label, x, y",
          cleanCode,
          body.category,
          label,
          dx,
          dy,
          this.now()
        )
        .one();
      this.broadcastToClients("markers_updated", {});
      return this.json(created);
    }

    const markerMatch = path.match(/^\/api\/markers\/(\d+)$/);
    if (markerMatch && request.method === "PATCH") {
      const id = Number(markerMatch[1]);
      const rows = this.sql.exec("SELECT * FROM warehouse_markers WHERE id = ?", id).toArray();
      if (rows.length === 0) return this.json({ detail: "العنصر غير موجود" }, 404);
      const body = (await request.json()) as { x: number; y: number; label?: string };
      const nx = Math.max(6.0, Math.min(94.0, body.x));
      const ny = Math.max(10.0, Math.min(90.0, body.y));
      this.sql.exec(
        "UPDATE warehouse_markers SET x = ?, y = ?, label = COALESCE(?, label) WHERE id = ?",
        nx,
        ny,
        body.label ? body.label.trim() : null,
        id
      );
      const updated = this.sql.exec("SELECT id, code, category, label, x, y FROM warehouse_markers WHERE id = ?", id).one();
      this.broadcastToClients("markers_updated", {});
      return this.json(updated);
    }

    if (markerMatch && request.method === "DELETE") {
      const id = Number(markerMatch[1]);
      const rows = this.sql.exec("SELECT id FROM warehouse_markers WHERE id = ?", id).toArray();
      if (rows.length === 0) return this.json({ detail: "العنصر غير موجود" }, 404);
      this.sql.exec("DELETE FROM warehouse_markers WHERE id = ?", id);
      this.broadcastToClients("markers_updated", {});
      return this.json({ ok: true });
    }

    if (path === "/api/qr/generate" && request.method === "GET") {
      const code = (url.searchParams.get("code") || "SECTION_A").trim().toUpperCase();
      const label = (url.searchParams.get("label") || code).trim();
      const download = url.searchParams.get("download") === "true";

      const qrSvg = new QRCode({
        content: code,
        padding: 2,
        width: 220,
        height: 220,
        color: "#0f172a",
        background: "#ffffff",
        ecl: "H",
        xmlDeclaration: false,
      }).svg();

      const cardSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320" viewBox="0 0 320 320">
        <rect width="320" height="320" rx="12" fill="#ffffff" stroke="#1e3a8a" stroke-width="4"/>
        <rect width="320" height="44" rx="8" fill="#172e5c"/>
        <text x="160" y="27" text-anchor="middle" fill="#e0f2fe" font-family="sans-serif" font-size="13" font-weight="bold">ROBOLINK 20316 | QR MARKER</text>
        <g transform="translate(50, 52)">${qrSvg}</g>
        <rect y="276" width="320" height="44" rx="8" fill="#f1f5f9"/>
        <text x="160" y="303" text-anchor="middle" fill="#0f172a" font-family="monospace" font-size="13" font-weight="bold">${code} | ${label}</text>
      </svg>`;

      const headers: Record<string, string> = {
        "Content-Type": "image/svg+xml; charset=utf-8",
        "Access-Control-Allow-Origin": "*",
      };
      if (download) {
        headers["Content-Disposition"] = `attachment; filename="${code}.svg"`;
      }
      return new Response(cardSvg, { headers });
    }

    return this.json({ detail: "Not Found" }, 404);
  }
}
