# RoboLink 20316 - Launch Backend and Frontend
Write-Host "Starting RoboLink 20316 (STEM Menofia Group 20316)..." -ForegroundColor Cyan

Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd A:\Alein-p\backend; py -m uvicorn app.main:app --reload --host 0.0.0.0 --port 8000"
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd A:\Alein-p\frontend; npm run dev"

Write-Host "Backend (8000) & Frontend (5173) launched! Connect your robot via robot_agent/robot_client.py." -ForegroundColor Green
