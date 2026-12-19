#!/bin/sh
set -eu

# Worker, verification, import dry runs and maintenance commands must never migrate.
case "${1:-} ${2:-}" in
  'node server.js'|'npm start')
    if [ "${TRUSTRED_RUN_MIGRATIONS:-true}" != "false" ]; then
      npm run migrate
    fi
    node scripts/course-health.js --schema
    ;;
esac

exec "$@"
