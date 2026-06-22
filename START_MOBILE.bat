@echo off
REM ════════════════════════════════════════════════════════════════
REM  NexGoal — ONE-CLICK mobile launcher (self-healing).
REM  Docker Desktop -> DB + Redis (waits until DB is REACHABLE) ->
REM  AI (:8000) -> Backend (:5000) -> Mobile app (:5555) -> opens app.
REM  node + python are on PATH, so no path quoting needed.
REM ════════════════════════════════════════════════════════════════
title NexGoal Launcher
set "DOCKER=C:\Program Files\Docker\Docker\resources\bin\docker.exe"

echo.
echo  ====================  NexGoal  ====================
echo.

REM --- 0. Free the app ports so we never hit "address in use" -------
echo  [0/5] Clearing old processes on :5000 :8000 :5555 ...
for %%P in (5000 8000 5555) do (
  for /f "tokens=5" %%I in ('netstat -ano ^| findstr ":%%P " ^| findstr LISTENING') do taskkill /F /PID %%I >nul 2>&1
)

REM --- 1. Make sure the Docker engine is running -------------------
"%DOCKER%" info >nul 2>&1
if errorlevel 1 (
  echo  [1/5] Starting Docker Desktop... please wait
  start "" "C:\Program Files\Docker\Docker\Docker Desktop.exe"
  :waitdocker
  timeout /t 5 /nobreak >nul
  "%DOCKER%" info >nul 2>&1
  if errorlevel 1 (
    echo        ...waiting for Docker engine
    goto waitdocker
  )
) else (
  echo  [1/5] Docker engine already running
)

REM --- 2. Database + cache (compose ensures the 5432 port mapping) --
echo  [2/5] Database + cache...
"%DOCKER%" compose -f "%~dp0docker-compose.yml" --env-file "%~dp0backend\.env" up -d postgres redis >nul 2>&1
if errorlevel 1 "%DOCKER%" start football_db football_redis >nul 2>&1

REM --- 2b. Wait until Postgres is actually REACHABLE from the host. --
REM  Docker Desktop's host->container port proxy sometimes fails to
REM  bind even when the container is healthy; a restart re-creates it.
REM  Starting the backend before this is ready is what caused the
REM  ECONNREFUSED / "payments schema init failed" / "0/17 indexes" errors.
set /a DBTRIES=0
:waitdb
node -e "const s=require('net').connect({host:'127.0.0.1',port:5432},()=>{s.destroy();process.exit(0)});s.on('error',()=>process.exit(1));s.setTimeout(1500,()=>{s.destroy();process.exit(1)});" >nul 2>&1
if not errorlevel 1 goto dbready
set /a DBTRIES+=1
if %DBTRIES%==4 (
  echo        ...database not reachable yet — refreshing Docker port proxy
  "%DOCKER%" restart football_db >nul 2>&1
)
if %DBTRIES% GEQ 30 (
  echo        WARNING: database still unreachable after many tries. Continuing anyway.
  goto dbready
)
timeout /t 2 /nobreak >nul
goto waitdb
:dbready
echo        Database reachable on localhost:5432

REM --- 3. AI prediction service (:8000) ----------------------------
echo  [3/5] AI prediction service (:8000)...
start "NexGoal AI (:8000)" /d "%~dp0ai" cmd /k python -m uvicorn main:app --host 0.0.0.0 --port 8000
timeout /t 6 /nobreak >nul

REM --- 4. Backend API (:5000) — only after the DB is ready ----------
echo  [4/5] Backend API (:5000)...
start "NexGoal Backend (:5000)" /d "%~dp0backend" cmd /k node src\server.js
timeout /t 6 /nobreak >nul

REM --- 5. Mobile app (:5555), no-cache static server ----------------
echo  [5/5] Mobile app (:5555)...
start "NexGoal Mobile (:5555)" /d "%~dp0mobile\build\web" cmd /k python "%~dp0mobile\serve_nocache.py" 5555
timeout /t 4 /nobreak >nul

start http://localhost:5555

echo.
echo  ===================================================
echo   NexGoal is running:   http://localhost:5555
echo   (give it ~10s, then Sign In)
echo   To stop everything:   double-click STOP.bat
echo  ===================================================
echo.
pause
