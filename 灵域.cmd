@echo off
node "%~dp0server\start.ts" --open %*
if errorlevel 1 (
  if "%~1"=="" pause
  exit /b 1
)
