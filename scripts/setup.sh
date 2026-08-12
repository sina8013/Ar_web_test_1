#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$PROJECT_DIR"

echo "[1/5] Checking system requirements..."
if ! command -v node >/dev/null 2>&1 || [ "$(node -p 'Number(process.versions.node.split(`.`)[0])' 2>/dev/null || echo 0)" -lt 18 ]; then
  echo "Node.js 18.18+ is required. Installing Node.js 22..."
  if command -v apt-get >/dev/null 2>&1; then
    SUDO=""; [ "$(id -u)" -ne 0 ] && SUDO="sudo"
    $SUDO apt-get update
    $SUDO apt-get install -y ca-certificates curl
    curl -fsSL https://deb.nodesource.com/setup_22.x | $SUDO -E bash -
    $SUDO apt-get install -y nodejs
  else
    echo "Automatic installation supports Debian/Ubuntu. Install Node.js 20+ and rerun."
    exit 1
  fi
fi

echo "[2/5] Installing locked npm dependencies..."
npm ci --ignore-scripts
echo "[3/5] Building production assets..."
npm run build
echo "[4/5] Preparing persistent storage and logs..."
mkdir -p storage/managed-targets logs
if [ ! -f storage/targets.json ]; then cp data/targets.json storage/targets.json; fi
if [ -d public/managed-targets/initial-target ] && [ ! -d storage/managed-targets/initial-target ]; then
  cp -R public/managed-targets/initial-target storage/managed-targets/initial-target
fi
echo "[5/5] Installing PM2..."
if ! command -v pm2 >/dev/null 2>&1; then
  if [ "$(id -u)" -eq 0 ]; then npm install -g pm2; else sudo npm install -g pm2; fi
fi
echo "Setup completed. Start with: npm run pm2:start"
echo "Internal app port: 3000"
