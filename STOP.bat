@echo off
REM ════════════════════════════════════════════════════════════════
REM  NexGoal — stop the app (AI, backend, mobile). Frees ports
REM  8000, 5000, 5555. Docker DB+Redis are left running (they hold
REM  your data and idle cheaply).
REM ════════════════════════════════════════════════════════════════
title NexGoal Stop
echo Stopping NexGoal...

for %%P in (8000 5000 5555 3000) do (
  for /f "tokens=5" %%I in ('netstat -ano ^| findstr ":%%P " ^| findstr LISTENING') do (
    taskkill /PID %%I /F >nul 2>&1
  )
)

echo Stopped. (Database left running — your data is safe.)
echo.
pause
