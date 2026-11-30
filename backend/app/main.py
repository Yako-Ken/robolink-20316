import asyncio
from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from .config import UPLOAD_DIR
from .database import Base, SessionLocal, engine
from .routers import auth, chat, hazards, markers, missions, qr, ws
from .services.robot_manager import robot_manager

async def heartbeat_watchdog():
    while True:
        await asyncio.sleep(1.0)
        db = SessionLocal()
        try:
            await robot_manager.check_heartbeat_timeout(db)
        except Exception:
            pass
        finally:
            db.close()

@asynccontextmanager
async def lifespan(app: FastAPI):
    Base.metadata.create_all(bind=engine)
    task = asyncio.create_task(heartbeat_watchdog())
    yield
    task.cancel()

app = FastAPI(
    title="RoboLink 20316 — Robot Fleet & Hybrid Chat Control API",
    description="STEM Menofia Group 20316 Warehouse Autonomous Robot Control Backend",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/uploads", StaticFiles(directory=str(UPLOAD_DIR)), name="uploads")

from pathlib import Path
from fastapi.responses import FileResponse

STATIC_DIR = Path(__file__).resolve().parent.parent / "static"

app.include_router(auth.router)
app.include_router(chat.router)
app.include_router(missions.router)
app.include_router(hazards.router)
app.include_router(markers.router)
app.include_router(qr.router)
app.include_router(ws.router)

if STATIC_DIR.exists():
    assets_dir = STATIC_DIR / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/")
    def serve_spa():
        return FileResponse(str(STATIC_DIR / "index.html"))
else:
    @app.get("/")
    def root():
        return {
            "project": "RoboLink 20316",
            "team": ["Reem Ehab", "Mayar Amin", "Nourseen Ahmed"],
            "school": "STEM Menofia Grade 12 (2026/2027)",
            "status": "running",
        }
