#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

DOCKER_CMD=(docker)
FIRST_RUN=0
OS="$(uname -s)"

# ── Helpers ──────────────────────────────────────────────────────────

info()  { printf '[INFO] %s\n' "$1"; }
ok()    { printf '[OK]   %s\n' "$1"; }
warn()  { printf '[WARN] %s\n' "$1"; }
fail()  { printf '[ERROR] %s\n' "$1" >&2; exit 1; }
step()  { printf '\n\033[36m%s\033[0m\n' "$1"; }

# ── Env file ─────────────────────────────────────────────────────────

load_env() {
  [ -f ".env" ] || return 0
  while IFS='=' read -r key value; do
    [[ "$key" =~ ^# ]] && continue
    [[ -z "$key" ]] && continue
    case "$key" in
      GITHUB_USERNAME|GITHUB_EMAIL|GITHUB_TOKEN|WEBDAV_USERNAME|WEBDAV_PASSWORD|WEBDAV_URL|WEBDAV_BACKEND|STORAGE_PROVIDER|ZOTERO_STORAGE_PATH|STORAGE_SHARE_URL)
        export "$key=$value" ;;
    esac
  done < .env
}

has_git_repo() {
  command -v git >/dev/null 2>&1 && [ -e "$SCRIPT_DIR/.git" ]
}

create_env_file() {
  step "[1/7] Projekt einrichten"

  if [ -f ".env" ]; then
    ok ".env ist vorhanden"
    load_env
    return
  fi

  FIRST_RUN=1
  echo "Erster Start – GitHub speichert nur den Code, niemals Zotero-Anhaenge."
  read -r -p "GitHub Benutzername: "   github_user
  read -r -p "GitHub E-Mail: "         github_email
  read -r -s -p "GitHub Personal Access Token (leer = Git bereits angemeldet): " github_token
  echo ""
  read -r -p "Cloud-Anbieter (onedrive, nextcloud, dropbox oder local; Standard: onedrive): " provider_input
  provider="$(printf '%s' "$provider_input" | tr '[:upper:]' '[:lower:]')"
  share_url=""
  if [[ "$provider_input" =~ ^https?:// ]]; then
    provider="onedrive"
    share_url="$provider_input"
    info "Der eingefuegte Link wird als OneDrive-Freigabelink gespeichert."
  fi
  provider="${provider:-onedrive}"
  case "$provider" in onedrive|nextcloud|dropbox|local) ;; *) warn "Unbekannter Anbieter '$provider'; verwende onedrive."; provider="onedrive" ;; esac
  default_storage_path="$HOME/OneDrive/LiteratureVault"
  # Bestehenden Ordner unter dem frueheren Namen weiterverwenden
  if [[ -d "$HOME/OneDrive/MyLiteratureVault" ]]; then default_storage_path="$HOME/OneDrive/MyLiteratureVault"; fi
  read -r -p "Lokal synchronisierter Cloud-Ordner (Standard: $default_storage_path): " storage_path
  storage_path="${storage_path:-$default_storage_path}"
  read -r -p "Optionaler Freigabelink zu diesem Ordner: " share_url_input
  share_url="${share_url_input:-$share_url}"

  # Zufaelliges WebDAV-Passwort statt eines festen Standardwerts
  # (erst lesen, dann filtern: "tr | head" bricht mit pipefail das Skript ab)
  webdav_password="$(head -c 4096 /dev/urandom | LC_ALL=C tr -dc 'A-Za-z0-9')"
  webdav_password="${webdav_password:0:24}"

  cat > .env <<EOF
# GitHub Configuration
GITHUB_USERNAME=$github_user
GITHUB_EMAIL=$github_email
GITHUB_TOKEN=$github_token

# WebDAV Server
WEBDAV_URL=http://localhost:8080
WEBDAV_USERNAME=zotero
WEBDAV_PASSWORD=$webdav_password
# rclone (Standard, ohne Docker) oder docker (alter Container-Weg)
WEBDAV_BACKEND=rclone

# External attachment storage - synced by the provider desktop app, never Git/LFS
STORAGE_PROVIDER=$provider
ZOTERO_STORAGE_PATH=$storage_path
STORAGE_SHARE_URL=$share_url
EOF

  chmod 600 .env
  # Ohne Git-Klon (z. B. ZIP-Download) gibt es keinen Git-Benutzer zu setzen
  if has_git_repo; then
    if [ -n "$github_user" ];  then git config user.name  "$github_user"; fi
    if [ -n "$github_email" ]; then git config user.email "$github_email"; fi
  fi
  export GITHUB_USERNAME="$github_user"
  export GITHUB_EMAIL="$github_email"
  export GITHUB_TOKEN="$github_token"
  export STORAGE_PROVIDER="$provider"
  export ZOTERO_STORAGE_PATH="$storage_path"
  export STORAGE_SHARE_URL="$share_url"
  export WEBDAV_URL="http://localhost:8080" WEBDAV_USERNAME="zotero" WEBDAV_BACKEND="rclone"
  export WEBDAV_PASSWORD="$webdav_password"
  ok ".env erstellt"
}

# ── Git pull ─────────────────────────────────────────────────────────

git_remote() {
  if [ -n "${GITHUB_TOKEN:-}" ]; then
    local b64
    b64="$(printf 'x-access-token:%s' "$GITHUB_TOKEN" | base64 | tr -d '\n')"
    git -c "http.https://github.com/.extraheader=AUTHORIZATION: basic $b64" "$@"
  else
    git "$@"
  fi
}

pull_remote_updates() {
  step "[2/7] GitHub-Stand pruefen"

  if ! has_git_repo; then
    info "Kein Git-Klon (z. B. ZIP-Download) – Aktualisierung uebersprungen."
    return
  fi

  if ! git_remote fetch --prune 2>/dev/null; then
    warn "Fetch fehlgeschlagen – arbeite lokal weiter."
    return
  fi

  if [ -n "$(git status --porcelain)" ]; then
    info "Pull uebersprungen (lokale Aenderungen vorhanden)."
    return
  fi

  if git_remote pull --ff-only 2>/dev/null; then
    ok "Repository ist aktuell"
  else
    warn "Fast-forward Pull nicht moeglich – bitte git status pruefen."
  fi
}

# ── Zotero ───────────────────────────────────────────────────────────

find_zotero_cmd() {
  # Native binary
  command -v zotero 2>/dev/null && return
  # Common Linux paths
  for p in /opt/zotero/zotero "$HOME/.local/bin/zotero" /usr/bin/zotero; do
    [ -x "$p" ] && { echo "$p"; return; }
  done
  # Flatpak
  flatpak list 2>/dev/null | grep -qi "org.zotero.Zotero" && echo "flatpak:org.zotero.Zotero" && return
  # macOS app
  [ -d "/Applications/Zotero.app" ] && echo "macos:Zotero" && return
  return 1
}

ensure_zotero_installed() {
  step "[3/7] Zotero pruefen"

  if find_zotero_cmd >/dev/null 2>&1; then
    ok "Zotero ist installiert"
    return
  fi

  case "$OS" in
    Darwin)
      if command -v brew >/dev/null 2>&1; then
        info "Installiere Zotero via Homebrew..."
        brew install --cask zotero && ok "Zotero installiert" && return
      fi
      warn "Bitte Zotero manuell installieren: https://www.zotero.org/download/"
      ;;
    Linux)
      if command -v flatpak >/dev/null 2>&1; then
        info "Installiere Zotero via Flatpak..."
        flatpak remote-add --if-not-exists flathub https://dl.flathub.org/repo/flathub.flatpakrepo 2>/dev/null || true
        flatpak install -y flathub org.zotero.Zotero && ok "Zotero installiert (Flatpak)" && return
      fi
      warn "Flatpak nicht gefunden. Zotero manuell installieren: https://www.zotero.org/download/"
      info "Flatpak installieren: https://flatpak.org/setup/"
      ;;
  esac
}

start_zotero() {
  local cmd
  cmd="$(find_zotero_cmd 2>/dev/null)" || { warn "Zotero nicht gefunden – bitte manuell starten."; return; }

  # Check if already running
  pgrep -x zotero >/dev/null 2>&1 && { ok "Zotero laeuft bereits"; return; }

  info "Starte Zotero..."
  case "$cmd" in
    flatpak:*)
      flatpak run "${cmd#flatpak:}" >/dev/null 2>&1 & ;;
    macos:*)
      open -a "${cmd#macos:}" >/dev/null 2>&1 || true ;;
    *)
      nohup "$cmd" >/dev/null 2>&1 & ;;
  esac
}

# ── PowerShell 7 (fuer vault-ui.ps1) ─────────────────────────────────

ensure_pwsh_installed() {
  step "[3b] PowerShell 7 pruefen (fuer Browser-UI)"

  if command -v pwsh >/dev/null 2>&1; then
    ok "PowerShell 7 ist installiert ($(pwsh --version 2>/dev/null))"
    return
  fi

  case "$OS" in
    Darwin)
      if command -v brew >/dev/null 2>&1; then
        info "Installiere PowerShell via Homebrew..."
        brew install powershell/tap/powershell && ok "PowerShell 7 installiert" && return
      fi
      ;;
    Linux)
      if command -v snap >/dev/null 2>&1; then
        info "Installiere PowerShell via Snap..."
        sudo snap install powershell --classic && ok "PowerShell 7 installiert" && return
      elif command -v apt-get >/dev/null 2>&1; then
        info "Installiere PowerShell via apt..."
        # Microsoft-Paketquelle
        local vid
        vid="$(. /etc/os-release 2>/dev/null && echo "${VERSION_ID:-22.04}")"
        local pkg_url="https://packages.microsoft.com/config/ubuntu/${vid}/packages-microsoft-prod.deb"
        if wget -q "$pkg_url" -O /tmp/_ms_prod.deb 2>/dev/null; then
          sudo dpkg -i /tmp/_ms_prod.deb 2>/dev/null && \
          sudo apt-get update -qq && \
          sudo apt-get install -y powershell && \
          ok "PowerShell 7 installiert" && return
        fi
      fi
      ;;
  esac

  warn "PowerShell 7 konnte nicht automatisch installiert werden."
  warn "Browser-UI nicht verfuegbar. Manuell: https://learn.microsoft.com/de-de/powershell/scripting/install/installing-powershell"
  info "Auto-Sync laeuft trotzdem (bash-Version)."
}

# ── Docker install ────────────────────────────────────────────────────

install_docker_linux() {
  if command -v apt-get >/dev/null 2>&1; then
    sudo apt-get update -qq
    sudo apt-get install -y docker.io docker-compose-plugin
    sudo systemctl enable --now docker || true
    sudo usermod -aG docker "$USER" || true
    return
  fi
  if command -v dnf >/dev/null 2>&1; then
    sudo dnf install -y docker docker-compose-plugin
    sudo systemctl enable --now docker || true
    return
  fi
  if command -v pacman >/dev/null 2>&1; then
    sudo pacman -S --noconfirm docker docker-compose
    sudo systemctl enable --now docker || true
    return
  fi
  fail "Kein unterstuetzter Paketmanager. Bitte Docker manuell installieren: https://docs.docker.com/engine/install/"
}

ensure_docker_installed() {
  step "[4/7] Docker pruefen"

  if command -v docker >/dev/null 2>&1; then
    ok "Docker CLI ist vorhanden"
    return
  fi

  case "$OS" in
    Darwin)
      if command -v brew >/dev/null 2>&1; then
        info "Installiere Docker Desktop via Homebrew..."
        brew install --cask docker
      else
        fail "Docker nicht installiert. Bitte installieren: https://www.docker.com/products/docker-desktop/"
      fi
      ;;
    Linux)
      info "Installiere Docker via Paketmanager..."
      install_docker_linux
      ;;
    *)
      fail "Betriebssystem nicht unterstuetzt."
      ;;
  esac
}

# ── Docker start ──────────────────────────────────────────────────────

docker_ready() {
  "${DOCKER_CMD[@]}" info >/dev/null 2>&1
}

start_docker() {
  step "[5/7] Docker starten"

  # Check with and without sudo
  if docker_ready; then
    ok "Docker Engine laeuft bereits"
    return
  fi
  if sudo docker info >/dev/null 2>&1; then
    DOCKER_CMD=(sudo docker)
    ok "Docker Engine laeuft (sudo erforderlich)"
    return
  fi

  case "$OS" in
    Darwin)
      info "Starte Docker Desktop..."
      open -a Docker 2>/dev/null || true
      ;;
    Linux)
      info "Starte Docker Daemon..."
      sudo systemctl start docker 2>/dev/null || sudo service docker start 2>/dev/null || true
      ;;
  esac

  printf 'Warte auf Docker Engine'
  local deadline=$(( $(date +%s) + 180 ))
  local attempt=0
  while [ "$(date +%s)" -lt "$deadline" ]; do
    sleep 3
    printf '.'
    attempt=$(( attempt + 1 ))
    if docker_ready; then
      echo " bereit"
      ok "Docker Engine ist bereit"
      return
    fi
    # Try sudo fallback on Linux
    if [ "$OS" = "Linux" ] && sudo docker info >/dev/null 2>&1; then
      DOCKER_CMD=(sudo docker)
      echo " bereit (sudo)"
      ok "Docker Engine ist bereit"
      return
    fi
  done
  echo ""
  fail "Docker Engine war nach 3 Minuten nicht bereit. Docker manuell starten und quickstart.sh erneut ausfuehren."
}

# ── WebDAV ────────────────────────────────────────────────────────────

webdav_ready() {
  local code
  code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 "http://localhost:8080" 2>/dev/null)"
  case "$code" in 200|401|207) return 0 ;; esac
  return 1
}

webdav_container_starting() {
  local state
  state="$("${DOCKER_CMD[@]}" inspect --format '{{.State.Status}}' zotero-webdav 2>/dev/null || true)"
  case "$state" in created|running|restarting) return 0 ;; esac
  return 1
}

start_webdav_docker() {
  step "[6/7] WebDAV Container starten"

  local storage_path="${ZOTERO_STORAGE_PATH:-$SCRIPT_DIR/data}"
  if [[ "$storage_path" != /* ]]; then storage_path="$SCRIPT_DIR/$storage_path"; fi
  export ZOTERO_STORAGE_PATH="$storage_path"
  mkdir -p "$storage_path/Projekte"
  info "Externer Speicher: $storage_path"

  # Load WebDAV credentials for docker-compose env substitution
  if [ -f ".env" ]; then
    while IFS='=' read -r key value; do
      case "$key" in WEBDAV_USERNAME|WEBDAV_PASSWORD|ZOTERO_STORAGE_PATH) export "$key=$value" ;; esac
    done < .env
  fi

  # Already healthy?
  if webdav_ready; then
    ok "WebDAV antwortet bereits auf http://localhost:8080"
    return
  fi

  info "Starte WebDAV Container..."
  local up_output
  if ! up_output="$("${DOCKER_CMD[@]}" compose up -d 2>&1)"; then
    if ! webdav_container_starting && ! grep -Eqi '^\s*Container\s+zotero-webdav\s+(Creating|Created|Starting)\s*$' <<< "$up_output"; then
      printf '%s\n' "$up_output"
      "${DOCKER_CMD[@]}" compose logs --tail 20 2>&1 || true
      fail "docker compose up -d fehlgeschlagen. Siehe Logs oben."
    fi
    warn "Docker erstellt den Container noch. Warte weiter auf WebDAV..."
  elif [ -n "$up_output" ]; then
    printf '%s\n' "$up_output"
  fi

  # Image extraction and volume setup can take substantially longer on laptops.
  printf 'Warte auf WebDAV (bis zu 8 Minuten)'
  local deadline=$(( $(date +%s) + 480 ))
  while [ "$(date +%s)" -lt "$deadline" ]; do
    if webdav_ready; then
      echo " OK"
      ok "WebDAV laeuft auf http://localhost:8080"
      return
    fi
    sleep 2
    printf '.'
  done
  echo ""

  "${DOCKER_CMD[@]}" ps --filter "name=zotero-webdav" --format "  {{.Names}} | {{.Status}} | {{.Ports}}" 2>/dev/null || true
  "${DOCKER_CMD[@]}" compose logs --tail 20 2>&1 || true
  fail "WebDAV war nach 8 Minuten nicht bereit. Siehe Container-Status und Logs oben."
}

# ── WebDAV ohne Docker (rclone) ───────────────────────────────────────
# Zotero braucht nur einen kleinen WebDAV-Server fuer die Anhaenge. rclone
# ist eine einzelne Programmdatei fuer Linux, macOS und Windows; Docker
# Desktop ist dafuer nicht mehr noetig. Mit WEBDAV_BACKEND=docker in .env
# bleibt der bisherige Container-Weg verfuegbar.

RCLONE_VERSION="v1.68.2"
RCLONE_BIN=""

rclone_sha256() {
  case "$1" in
    linux-amd64) echo "0e6fa18051e67fc600d803a2dcb10ddedb092247fc6eee61be97f64ec080a13c" ;;
    linux-arm64) echo "c6e9d4cf9c88b279f6ad80cd5675daebc068e404890fa7e191412c1bc7a4ac5f" ;;
    osx-amd64)   echo "cdc685e16abbf35b6f47c95b2a5b4ad73a73921ff6842e5f4136c8b461756188" ;;
    osx-arm64)   echo "323f387b32bcf9ddfc3874f01879a0b2689dbd91309beb8c3a4410db04d0c41f" ;;
  esac
}

sha256_of() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | cut -d' ' -f1
  else shasum -a 256 "$1" | cut -d' ' -f1; fi
}

ensure_rclone() {
  step "[4/7] WebDAV-Server (rclone) pruefen"

  local local_bin="$SCRIPT_DIR/.tools/rclone/rclone"
  if [ -x "$local_bin" ]; then
    RCLONE_BIN="$local_bin"
  elif command -v rclone >/dev/null 2>&1; then
    RCLONE_BIN="$(command -v rclone)"
  else
    local os arch
    case "$OS" in
      Darwin) os="osx" ;;
      Linux)  os="linux" ;;
      *) fail "Betriebssystem nicht unterstuetzt." ;;
    esac
    case "$(uname -m)" in
      x86_64|amd64)  arch="amd64" ;;
      arm64|aarch64) arch="arm64" ;;
      *) fail "Prozessor $(uname -m) nicht unterstuetzt. Bitte rclone manuell installieren: https://rclone.org/install/" ;;
    esac
    command -v unzip >/dev/null 2>&1 || fail "unzip fehlt. Bitte installieren (z. B. sudo apt install unzip) und erneut starten."

    local name="rclone-$RCLONE_VERSION-$os-$arch"
    local tmp
    tmp="$(mktemp -d)"
    info "Lade rclone $RCLONE_VERSION ($os/$arch) einmalig von GitHub..."
    if ! curl -fsSL -o "$tmp/rclone.zip" "https://github.com/rclone/rclone/releases/download/$RCLONE_VERSION/$name.zip"; then
      rm -rf "$tmp"
      fail "rclone konnte nicht geladen werden. Internetverbindung pruefen."
    fi
    if [ "$(sha256_of "$tmp/rclone.zip")" != "$(rclone_sha256 "$os-$arch")" ]; then
      rm -rf "$tmp"
      fail "Pruefsumme von rclone stimmt nicht. Download abgebrochen."
    fi
    unzip -q "$tmp/rclone.zip" -d "$tmp"
    mkdir -p "$SCRIPT_DIR/.tools/rclone"
    mv "$tmp/$name/rclone" "$local_bin"
    chmod +x "$local_bin"
    rm -rf "$tmp"
    RCLONE_BIN="$local_bin"
  fi

  "$RCLONE_BIN" version >/dev/null 2>&1 || fail "rclone ist nicht ausfuehrbar: $RCLONE_BIN"
  ok "rclone bereit ($("$RCLONE_BIN" version | head -1))"
}

start_webdav_rclone() {
  step "[5/7] WebDAV-Server starten"

  local storage_path="${ZOTERO_STORAGE_PATH:-$SCRIPT_DIR/data}"
  if [[ "$storage_path" != /* ]]; then storage_path="$SCRIPT_DIR/$storage_path"; fi
  export ZOTERO_STORAGE_PATH="$storage_path"
  mkdir -p "$storage_path/Projekte" "$storage_path/zotero"
  info "Externer Speicher: $storage_path"

  if webdav_ready; then
    ok "WebDAV antwortet bereits auf http://localhost:8080"
    return
  fi
  [ -n "${WEBDAV_PASSWORD:-}" ] || fail "WEBDAV_PASSWORD fehlt in .env."

  # Zugangsdaten per Umgebungsvariable, damit das Passwort nicht in der
  # Prozessliste steht. Nur an 127.0.0.1 gebunden: nicht aus dem WLAN erreichbar.
  RCLONE_USER="${WEBDAV_USERNAME:-zotero}" RCLONE_PASS="$WEBDAV_PASSWORD" \
    nohup "$RCLONE_BIN" serve webdav "$storage_path" --addr 127.0.0.1:8080 \
    > "$SCRIPT_DIR/webdav.log" 2>&1 &
  local pid=$!

  printf 'Warte auf WebDAV'
  local deadline=$(( $(date +%s) + 20 ))
  while [ "$(date +%s)" -lt "$deadline" ]; do
    if webdav_ready; then
      echo " OK"
      ok "WebDAV laeuft auf http://localhost:8080 (rclone, PID: $pid)"
      return
    fi
    sleep 1
    printf '.'
  done
  echo ""
  tail -n 20 "$SCRIPT_DIR/webdav.log" 2>/dev/null || true
  fail "WebDAV-Server ist nicht gestartet. Siehe webdav.log (laeuft evtl. schon etwas auf Port 8080?)."
}

# ── Auto-Sync ─────────────────────────────────────────────────────────

start_auto_sync() {
  step "[7/7] Auto-Sync und UI starten"

  if pgrep -f "auto-sync\.(ps1|sh)" >/dev/null 2>&1; then
    ok "Auto-Sync laeuft bereits"
  else
    if command -v pwsh >/dev/null 2>&1; then
      nohup pwsh -NoProfile -File "$SCRIPT_DIR/auto-sync.ps1" \
        -WatchPath "${ZOTERO_STORAGE_PATH:-$SCRIPT_DIR/data}" \
        > "$SCRIPT_DIR/auto-sync.log" 2>&1 &
      ok "Auto-Sync gestartet via pwsh (PID: $!)"
    else
      chmod +x "$SCRIPT_DIR/auto-sync.sh"
      nohup "$SCRIPT_DIR/auto-sync.sh" "${ZOTERO_STORAGE_PATH:-$SCRIPT_DIR/data}" \
        > "$SCRIPT_DIR/auto-sync.log" 2>&1 &
      ok "Auto-Sync gestartet via bash (PID: $!)"
    fi
    info "Log: $SCRIPT_DIR/auto-sync.log"
  fi
}

# ── UI ────────────────────────────────────────────────────────────────

start_ui() {
  if ! command -v pwsh >/dev/null 2>&1; then
    warn "Browser-UI benoetigt PowerShell 7. Auto-Sync laeuft trotzdem."
    warn "pwsh installieren: https://learn.microsoft.com/de-de/powershell/scripting/install/installing-powershell"
    return
  fi

  # Antwort der Oberflaeche pruefen: ein Prozessname allein genuegt nicht
  if curl -fsS --noproxy "*" --max-time 3 -o /dev/null "http://localhost:8765/api/status" 2>/dev/null; then
    ok "UI laeuft bereits auf http://localhost:8765"
  else
    nohup pwsh -NoProfile -File "$SCRIPT_DIR/vault-ui.ps1" \
      > "$SCRIPT_DIR/vault-ui.log" 2>&1 &
    ok "UI gestartet: http://localhost:8765 (PID: $!)"
    sleep 2
  fi

  # Open browser
  if command -v open     >/dev/null 2>&1; then open     "http://localhost:8765" 2>/dev/null || true; fi
  if command -v xdg-open >/dev/null 2>&1; then xdg-open "http://localhost:8765" >/dev/null 2>&1 || true; fi
}

# ── Main ──────────────────────────────────────────────────────────────

echo "=========================================="
echo " LiteratureVault Quickstart"
echo "=========================================="

create_env_file
pull_remote_updates
ensure_zotero_installed
ensure_pwsh_installed
command -v sqlite3 >/dev/null 2>&1 || warn "sqlite3 fehlt: Die Projekt-Zeitlinie bleibt leer. Installieren z. B. mit: sudo apt install sqlite3"
if [ "${WEBDAV_BACKEND:-rclone}" = "docker" ]; then
  ensure_docker_installed
  start_docker
  start_webdav_docker
else
  ensure_rclone
  start_webdav_rclone
fi
start_auto_sync
start_ui
start_zotero

echo ""
echo "Fertig! Alle Dienste laufen."
echo ""
echo "  WebDAV:  http://localhost:8080   Benutzer: ${WEBDAV_USERNAME:-zotero}   Passwort: siehe .env"
echo "  UI:      http://localhost:8765"
echo ""

if [ "$FIRST_RUN" = "1" ]; then
  echo "ZOTERO EINRICHTEN (Erster Start):"
  echo "  1. Zotero wurde gestartet – anmelden oder registrieren:"
  echo "     https://www.zotero.org/user/login"
  echo ""
  echo "  2. In Zotero: Bearbeiten -> Einstellungen -> Sync -> Datei-Sync"
  echo "     Methode:   WebDAV"
  echo "     URL:       http://localhost:8080"
  echo "     Benutzer:  zotero"
  echo "     Passwort:  siehe WEBDAV_PASSWORD in .env"
  echo "     -> 'Server pruefen' klicken"
  echo ""
  read -r -p "Enter druecken wenn Zotero eingerichtet ist..."
else
  echo "In Zotero: Einstellungen -> Sync -> Datei-Sync -> WebDAV -> Server pruefen."
fi
