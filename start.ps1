# Football Analytics — Start All Services
# Run this file to start the entire project: docker + backend + AI + frontend

Write-Host "Starting Football Analytics..." -ForegroundColor Cyan

# 1. Start Docker containers (PostgreSQL + Redis)
Write-Host "`n[1/4] Starting database and cache..." -ForegroundColor Yellow
docker-compose up -d postgres redis
Start-Sleep -Seconds 5

# 2. Start AI service in new window
Write-Host "[2/4] Starting AI service (port 8000)..." -ForegroundColor Yellow
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$PSScriptRoot\ai'; python main.py"

Start-Sleep -Seconds 3

# 3. Start backend in new window
Write-Host "[3/4] Starting backend (port 5000)..." -ForegroundColor Yellow
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$PSScriptRoot\backend'; npm run dev"

Start-Sleep -Seconds 3

# 4. Start frontend in new window
Write-Host "[4/4] Starting frontend (port 3000)..." -ForegroundColor Yellow
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$PSScriptRoot\frontend'; npm start"

Write-Host "`nAll services starting..." -ForegroundColor Green
Write-Host "Frontend:  http://localhost:3000" -ForegroundColor White
Write-Host "Backend:   http://localhost:5000" -ForegroundColor White
Write-Host "AI:        http://localhost:8000" -ForegroundColor White
Write-Host "`nClose the opened windows to stop the services." -ForegroundColor Gray
