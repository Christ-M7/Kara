#!/usr/bin/env bash
# فاز P6 (نسخهٔ ۵۰.۰) — اجرای ماتریس کامل آزمون کارا در یک نشانهٔ سرور زنده
# چرا خودبسنده: bun اسکریپت‌های pre/post را اجرا نمی‌کند و سرور نشست‌محور است؛
# این اسکریپت سرور را با فلگ OTP آزمایشی می‌سازد، seed صریح می‌کند و همهٔ
# سوئیت‌ها را یک‌جا اجرا و خلاصهٔ تک‌خطی می‌دهد. استفاده:
#   bash scripts/run-matrix.sh            # همهٔ سوئیت‌ها
#   bash scripts/run-matrix.sh p6-smoke   # فقط سوئیت‌های مشخص
set -u
cd /home/z/my-project

pkill -f "next dev" 2>/dev/null
sleep 2
ENABLE_DEV_OTP=1 setsid nohup bun run dev > /tmp/kara-dev-matrix.log 2>&1 &
SERVER_PID=$!
code=000
for i in $(seq 1 40); do
  sleep 3
  code=$(curl -s -o /dev/null -w "%{http_code}" -m 4 http://localhost:3000/api/health 2>/dev/null)
  if [ "$code" = "200" ]; then break; fi
done
if [ "$code" != "200" ]; then
  echo "SERVER-FAILED code=$code"
  tail -20 /tmp/kara-dev-matrix.log
  exit 1
fi
echo "SERVER-READY"
timeout 120 bun run db:seed 2>&1 | tail -2 || true

if [ "$#" -gt 0 ]; then SUITES="$*"; else
  SUITES="kara-harness p1-guard-test p2-smoke p3-smoke p4-smoke p5-smoke p6-smoke p7-smoke backup-drill v44-smoke"
fi
FAILED=""
for suite in $SUITES; do
  timeout 240 bun "scripts/$suite.ts" > "/tmp/m-$suite.log" 2>&1
  ec=$?
  last=$(tail -1 "/tmp/m-$suite.log" | head -c 170)
  echo "SUITE $suite exit=$ec :: $last"
  if [ "$ec" != "0" ]; then FAILED="$FAILED $suite"; fi
done

echo "--- samples ---"
wc -l db/ops/samples.jsonl 2>/dev/null || echo missing
if [ -n "$FAILED" ]; then echo "FAILED-SUITES:$FAILED"; exit 1; fi
echo "ALL-GREEN"
