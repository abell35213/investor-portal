# Production image: clamd and the scan worker in one container.
# Based on the official ClamAV image, which ships with a signature database and runs freshclam
# to keep it current. Needs about 2 GB of memory (clamd loads every signature into RAM).
FROM clamav/clamav:stable

RUN apk add --no-cache nodejs

# Fail closed on files clamd would otherwise skip as too big: raise the limits above the
# portal's 25 MB cap and alert (report FOUND) on anything over them.
ENV CLAMD_CONF_StreamMaxLength=30M \
    CLAMD_CONF_MaxFileSize=30M \
    CLAMD_CONF_MaxScanSize=120M \
    CLAMD_CONF_AlertExceedsMax=yes \
    PORT=8080

COPY clamd.mjs server.mjs start.sh /opt/scan-worker/
RUN chmod +x /opt/scan-worker/start.sh

EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=10s --start-period=180s CMD wget -qO- http://127.0.0.1:8080/health || exit 1

# The base image's /init starts freshclam and clamd; start.sh adds the worker.
ENTRYPOINT ["/opt/scan-worker/start.sh"]
