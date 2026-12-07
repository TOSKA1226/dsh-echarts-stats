@echo off
chcp 65001 >nul
cd /d "%~dp0"
powershell -NoProfile -Command "try{ $r=Invoke-WebRequest -Uri 'http://127.0.0.1:7788/api/index' -TimeoutSec 2 -UseBasicParsing; if($r.StatusCode -eq 200){ exit 0 } }catch{}; exit 1" >nul 2>&1
if %errorlevel%==0 (
  echo 报表库已由 dsh 托管运行：http://127.0.0.1:7788
  start "" http://127.0.0.1:7788
  exit /b 0
)
echo dsh 未运行或插件未启用，临时起一个独立实例...
start "echarts-stats-server" /min cmd /c "node scripts\server.mjs --port 7788"
timeout /t 2 >nul
start "" http://127.0.0.1:7788
