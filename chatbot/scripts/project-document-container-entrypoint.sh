#!/bin/sh
set -eu

if [ "${PHASE15_PROJECT_DOCUMENTS_AWS_ENABLED:-}" = true ]; then
  # FreshClam verifies signatures and updates definitions atomically. Start the
  # web process even when the updater cannot reach the CDN. Document readiness
  # stays off until ClamAV can load current definitions and scan successfully.
  /usr/bin/freshclam --daemon --checks=12 --stdout || echo "Project document signature updater could not start" >&2
fi

exec "$@"
