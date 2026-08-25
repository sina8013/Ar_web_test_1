#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$PROJECT_DIR"
mkdir -p logs backups storage/managed-targets storage/managed-collections storage/general
pm2 startOrReload ecosystem.config.cjs --env production --update-env
pm2 save
pm2 status image-target-ar
echo "Application: http://0.0.0.0:3000"
echo "Proxy port 3000 through an HTTPS domain in Nginx/Caddy for mobile camera access."
