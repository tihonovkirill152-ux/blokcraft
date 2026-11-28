#!/bin/bash
# Держит сервер запущенным (перезапуск при падении)
cd "$(dirname "$0")"
while true; do PORT=${PORT:-3000} node server.js >> /tmp/mc-server.log 2>&1; sleep 1; done
