#!/usr/bin/env bash
# Disposable CI only. Never use these credentials or synthetic signatures in production.
set -euo pipefail
if [[ "${CI:-}" != true || "${S3_ENDPOINT:-}" != http://127.0.0.1:9000 || "${S3_BUCKET:-}" != plpde-ci-photos || "${CLAMD_HOST:-}" != 127.0.0.1 ]]; then
  echo "Refusing to create photo infrastructure outside the disposable CI environment."
  exit 1
fi
docker run -d --name plpde-ci-s3 -p 127.0.0.1:9000:9000 \
  -e MINIO_ROOT_USER="$S3_ACCESS_KEY_ID" -e MINIO_ROOT_PASSWORD="$S3_SECRET_ACCESS_KEY" \
  quay.io/minio/minio:RELEASE.2025-04-22T22-12-26Z server /data
for attempt in $(seq 1 60); do
  if curl -fsS http://127.0.0.1:9000/minio/health/ready >/dev/null; then break; fi
  sleep 2
done
curl -fsS --aws-sigv4 "aws:amz:us-east-1:s3" --user "$S3_ACCESS_KEY_ID:$S3_SECRET_ACCESS_KEY" \
  -X PUT "$S3_ENDPOINT/$S3_BUCKET"
# Exercise the real ClamAV engine with a deterministic harmless test signature.
# Production must use the provider's maintained signature database instead.
scan_dir="$(mktemp -d)"
chmod 755 "$scan_dir"
printf 'PLPDE.Test.Photo:0:*:504c5044455f43495f5343414e5f4d41524b4552\n' > "$scan_dir/ci.ndb"
cat > "$scan_dir/clamd.conf" <<'CONF'
Foreground yes
TCPAddr 0.0.0.0
TCPSocket 3310
DatabaseDirectory /ci
StreamMaxLength 10M
MaxFileSize 10M
MaxScanSize 20M
CONF
docker run -d --name plpde-ci-scanner -p 127.0.0.1:3310:3310 \
  -v "$scan_dir:/ci:ro" --entrypoint clamd clamav/clamav:1.4.7_base --config-file=/ci/clamd.conf
for attempt in $(seq 1 60); do
  if python3 -c 'import socket; s=socket.create_connection(("127.0.0.1",3310),2); s.sendall(b"zPING\0"); assert s.recv(64).startswith(b"PONG"); s.close()' 2>/dev/null; then exit 0; fi
  sleep 2
done
docker logs plpde-ci-scanner
exit 1
