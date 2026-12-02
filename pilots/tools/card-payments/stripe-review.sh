#!/usr/bin/env bash
# stripe-review.sh: a fresh Opus agent reviews the Mermaid card payments design and build against a Stripe-like future.
# Blind to every measured result and to Munkee. Starts after the weekly usage reset (or when $C/review-go exists).
# Waits out usage limits. Safe to start again.
set -u
C=/home/ash/github/munkee-setup/card; R=$C/runs; LOG=$C/log; W=/home/ash/github/munkee-pilot-lanes/card-payments/stripe-review
RA=/home/ash/github/munkee-setup/design/run-agent.sh; RESET=1796090700
export PATH=/home/ash/.nvm/versions/node/v24.21.0/bin:$PATH
say(){ echo "$(date '+%F %T') $*" >> "$LOG"; }
until [ -f "$C/review-go" ] || [ "$(date +%s)" -ge "$RESET" ]; do sleep 60; done
[ -f "$R/review.session" ] || cat /proc/sys/kernel/random/uuid > "$R/review.session"
n=$(ls "$R"/review-[0-9]*.time 2>/dev/null | wc -l)
while :; do
  if [ "$n" -gt 0 ] && grep -q -m1 -E '^[*#` ]*DONE' "$R/review-$n.txt" 2>/dev/null; then break; fi
  n=$((n + 1))
  if [ "$n" = 1 ]; then say "stripe review start"; "$RA" strong "$W" "$C/stripe-review.txt" "$R/review-$n" 90 --session-id "$(cat "$R/review.session")" >> "$LOG" 2>&1
  else say "stripe review resume (file $n)"; { echo "Carry on with this task from where you are and finish it. Here it is again:"; echo; cat "$C/stripe-review.txt"; } > "$R/review.again.txt"
    "$RA" strong "$W" "$R/review.again.txt" "$R/review-$n" 60 --resume "$(cat "$R/review.session")" >> "$LOG" 2>&1; fi
  grep -q -m1 -E '^[*#` ]*DONE' "$R/review-$n.txt" 2>/dev/null && break
  if [ ! -s "$R/review-$n.json" ] && grep -q "^exit 124" "$R/review-$n.time"; then continue; fi
  node -e 'let j;try{j=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"))}catch{process.exit(0)};process.exit(j.is_error?0:1)' "$R/review-$n.json" && { say "stripe review: refused; waiting 30 minutes"; sleep 1800; }
  [ "$n" -gt 12 ] && { say "stripe review gave up"; exit 1; }
done
cp "$R/review-$n.txt" "$R/review.reply"; say "stripe review finished"; echo STRIPE REVIEW DONE
