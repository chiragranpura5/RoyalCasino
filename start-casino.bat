@echo off
title Royal Arena Server & Cloudflare Tunnel
echo Starting Royal Arena Node.js server...
start "Royal Arena Server" cmd /k "node server.js"

timeout /t 3 /nobreak >nul

echo Starting Cloudflare Tunnel...
start "Cloudflare Tunnel" cmd /k "cloudflared tunnel --url http://localhost:3000"

echo.
echo Both windows are now running!
echo Look in the Cloudflare Tunnel window for your public https://...trycloudflare.com link.
pause
