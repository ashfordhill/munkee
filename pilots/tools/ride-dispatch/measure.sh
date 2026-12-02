#!/usr/bin/env bash
# measure.sh (was youtube-lanes/tools/ride-measure.sh): once the ride dispatch test suite and both builds exist, tells the suite's author the owner's
# decision on the metrics, then runs the test suite against both builds, twice each (munkee, mermaid; then mermaid, munkee).
# One measured run at a time on this machine, shared with the YouTube test runs (runs/measure.flock).
set -u
YL=/home/ash/github/youtube-lanes; RD=/home/ash/github/munkee-setup/ride; S=/home/ash/github/munkee-pilot-lanes/ride-dispatch; O=$S/results; mkdir -p "$O"
RA=/home/ash/github/munkee-setup/design/run-agent.sh
export PATH=/home/ash/.nvm/versions/node/v24.21.0/bin:$PATH
say(){ echo "$(date '+%F %T') $*" >> "$O/log"; }
finished(){ grep -q -m1 -E '^[*#` ]*(DONE|BLOCKED)' "$1" 2>/dev/null; }
port(){ case "$1" in munkee) echo 8731 ;; mermaid) echo 8761 ;; esac; }
exec 9> "$YL/runs/measure.flock"
until [ -f "$RD/runs/suite.done" ]; do [ -f "$RD/done" ] && { say "the test suite was never finished"; echo RIDE MEASURING STOPPED; exit 1; }; sleep 60; done
if [ ! -f "$RD/runs/approved.done" ]; then n=0
  until finished "$RD/runs/approved-$n.txt"; do n=$((n + 1)); [ "$n" -gt 200 ] && break; [ "$n" -gt 1 ] && sleep 900; say "telling the suite's author the owner's decision (try $n)"
    "$RA" fable "$S/test-suite" "$RD/approved.txt" "$RD/runs/approved-$n" 90 --resume "$(cat "$RD/runs/suite.session")" >> "$O/log" 2>&1; done
  finished "$RD/runs/approved-$n.txt" && date > "$RD/runs/approved.done"
fi
[ -f "$RD/runs/approved.done" ] || { say "the owner's change was not applied; not measuring"; echo RIDE MEASURING STOPPED; exit 1; }
until [ -f "$RD/done" ]; do sleep 60; done
say "suite approved and builds finished: munkee $(cat "$RD/runs/munkee/state" 2>/dev/null), mermaid $(cat "$RD/runs/mermaid/state" 2>/dev/null)"
for pass in 1 2; do
  if [ "$pass" = 1 ]; then order="munkee mermaid"; else order="mermaid munkee"; fi
  for lane in $order; do
    [ "$(cat "$RD/runs/$lane/state" 2>/dev/null)" = DONE ] || { say "$lane was not built to the end; not measured"; continue; }
    out="$O/$lane-$pass.json"; [ -s "$out" ] && continue
    flock 9; : > "$O/$lane-$pass.agents"
    ( while :; do if pgrep -f "claude -p" >/dev/null; then echo 1; else echo 0; fi >> "$O/$lane-$pass.agents"; sleep 30; done ) & sampler=$!
    say "$lane pass $pass start (load $(cut -d' ' -f1-3 /proc/loadavg))"
    (cd "$S/test-suite" && timeout 9000 suite/run.sh --dir "$S/builds/$lane" --project "rdm-$lane" --port "$(port "$lane")" --out "$out" > "$O/$lane-$pass.log" 2>&1) || say "$lane pass $pass ended with an error or ran out of time"
    kill "$sampler" 2>/dev/null; wait "$sampler" 2>/dev/null
    (cd "$S/builds/$lane" && PORT=$(port "$lane") docker compose -p "rdm-$lane" down --volumes --remove-orphans --timeout 5 >/dev/null 2>&1 || true)
    say "$lane pass $pass end: agents were working in $(grep -c 1 "$O/$lane-$pass.agents" || true) of $(wc -l < "$O/$lane-$pass.agents") half-minutes"; flock -u 9; sleep 60
  done
done
say "ride dispatch measured"; echo RIDE MEASURING DONE
