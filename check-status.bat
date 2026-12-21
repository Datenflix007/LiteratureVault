@echo off
setlocal
cd /d "%~dp0"

title MyLiteratureVault Status
echo.
echo ========================================
echo MyLiteratureVault Status
echo ========================================
echo.

echo [1] WebDAV-Server
powershell -NoProfile -Command "try { $r = Invoke-WebRequest http://localhost:8080 -UseBasicParsing -TimeoutSec 3; $c = $r.StatusCode } catch { $c = [int]$_.Exception.Response.StatusCode }; if ($c -in 200,207,401) { '[OK] WebDAV antwortet' } else { '[WARN] WebDAV antwortet nicht - quickstart.bat erneut starten' }; if (Get-Process rclone -ErrorAction SilentlyContinue) { '     (rclone)' } elseif (Get-Command docker -ErrorAction SilentlyContinue) { docker ps --filter name=zotero-webdav --format '     (Docker: {{.Status}})' }"
echo.

echo [2] WebDAV URL
echo http://localhost:8080
echo Benutzer: zotero
echo Passwort: siehe .env
echo.

echo [3] Auto-Sync
powershell -NoProfile -Command "$p = Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*auto-sync.ps1*' }; if ($p) { '[OK] Auto-Sync laeuft' } else { '[WARN] Auto-Sync wurde nicht gefunden' }"
echo.

echo [4] UI
powershell -NoProfile -Command "$p = Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*vault-ui.ps1*' }; if ($p) { '[OK] UI laeuft: http://localhost:8765' } else { '[WARN] UI wurde nicht gefunden' }"
echo.

echo [5] Git Status
git status --short
echo.

pause
