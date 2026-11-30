# RoboLink 20316 - Launch Backend, Robot Simulator, and Frontend in separate PowerShell windows
Write-Host "Starting RoboLink 20316 (STEM Menofia Group 20316)..." -ForegroundColor Cyan

Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd A:\Alein-p\backend; py -m uvicorn app.main:app --reload --host 0.0.0.0 --port 8000"
Start-Sleep -Seconds 2
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd A:\Alein-p\robot_simulator; py mock_robot.py"
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd A:\Alein-p\frontend; npm run dev"

Write-Host "All services launched! Open http://localhost:5173 in your browser." -ForegroundColor Green
