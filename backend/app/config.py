from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
UPLOAD_DIR = BASE_DIR / "uploads"
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

DATABASE_URL = f"sqlite:///{BASE_DIR / 'robochat.db'}"

SECRET_KEY = "stem-menofia-group-20316-secret-key-change-in-prod"
ALGORITHM = "HS256"

# Robot safety & operational thresholds
HEARTBEAT_TIMEOUT_SECONDS = 4.0
MIN_SAFE_BATTERY_PERCENT = 20

# Valid warehouse layout for validation
VALID_SECTIONS = ["A", "B", "C", "D"]
VALID_DESTINATIONS = ["خط الإنتاج 1", "خط الإنتاج 2", "Production Line 1", "Production Line 2"]
