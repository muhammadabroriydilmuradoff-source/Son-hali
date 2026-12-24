@echo off
cd /d "%~dp0"
echo Uskudar - Sile Mercedes-Benz EQE 350 3D Simulasyonu baslatiliyor...
powershell -NoProfile -Command "if (-not (Test-NetConnection -ComputerName 127.0.0.1 -Port 5173 -InformationLevel Quiet)) { Start-Process -FilePath 'node' -ArgumentList 'server.mjs' -WorkingDirectory '%~dp0' -WindowStyle Minimized; Start-Sleep -Seconds 1 }"
start "" "http://127.0.0.1:5173"
