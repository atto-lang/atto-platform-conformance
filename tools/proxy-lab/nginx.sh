#!/usr/bin/env bash
# Runs nginx.conf in the foreground from a scratch folder. Usage: nginx.sh WORKERS
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
run="$(mktemp -d)"
exec nginx -p "$run" -e stderr -c "$here/nginx.conf" -g "daemon off; worker_processes ${1:-4};"
