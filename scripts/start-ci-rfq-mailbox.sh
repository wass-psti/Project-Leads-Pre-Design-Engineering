#!/usr/bin/env bash
set -euo pipefail
if [[ "${CI:-}" != true || "${RFQ_TEST_MAIL_URL:-}" != http://127.0.0.1:8025 ]]; then
  echo "RFQ test mailbox requires disposable CI."
  exit 1
fi
docker run -d --name plpde-ci-mail -p 127.0.0.1:8025:8025 axllent/mailpit:v1.34.1
for attempt in $(seq 1 40); do
  if curl -fsS http://127.0.0.1:8025/api/v1/info >/dev/null; then exit 0; fi
  sleep 1
done
docker logs plpde-ci-mail
exit 1
