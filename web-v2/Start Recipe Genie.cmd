@echo off
setlocal
cd /d "%~dp0"
echo Recipe Genie sample preview: http://127.0.0.1:3263/planner
echo Keep this window open while using the preview. Press Ctrl+C to stop.
if exist "C:\node-v22.23.1-win-arm64\node.exe" set "PATH=C:\node-v22.23.1-win-arm64;%PATH%"
node node_modules/next/dist/bin/next dev --webpack -H 127.0.0.1 -p 3263
if errorlevel 1 pause
