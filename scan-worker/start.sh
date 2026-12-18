#!/bin/sh
# Starts ClamAV (the base image's /init: freshclam + clamd) and the scan worker.
# If either exits, the container exits, so the platform restarts it.
set -eu

/init &
CLAMAV_PID=$!

node /opt/scan-worker/server.mjs &
WORKER_PID=$!

# Exit when either process stops (busybox sh has no `wait -n`).
while kill -0 "$CLAMAV_PID" 2>/dev/null && kill -0 "$WORKER_PID" 2>/dev/null; do
  sleep 5
done
exit 1
