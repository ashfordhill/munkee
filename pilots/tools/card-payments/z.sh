#!/usr/bin/env bash
# z.sh: Version Z of card payments (owner, 2026-11-30): the brief alone -> a fresh planner -> one fresh builder per slice,
# then the same test suite, three times. No architect, no design, no lessons catalogue.
# Starts only when the Munkee/Mermaid measurements are over (so its build never loads a measured run) and after the
# weekly usage reset (about 20:00 on 2026-11-30), unless $C/z-go exists. Spends tokens only in the build.
set -u
C=/home/ash/github/munkee-setup/card; PL=/home/ash/github/munkee-pilot-lanes/card-payments
S=$PL/test-suite; O=$PL/results; mkdir -p "$O"
export PATH=/home/ash/.nvm/versions/node/v24.21.0/bin:$PATH
say(){ echo "$(date '+%F %T') $*" >> "$O/log"; }
RESET=1796090700   # 2026-11-30 about 20:05, five minutes after the weekly usage resets
exec 9> /home/ash/github/youtube-lanes/runs/measure.flock

while pgrep -f "card/measure\.sh" >/dev/null; do sleep 60; done
if [ ! -f "$C/runs/brief/state" ] || [ "$(cat "$C/runs/brief/state")" != DONE ]; then
  if [ ! -f "$C/z-go" ] && [ "$(date +%s)" -lt "$RESET" ]; then say "Version Z waits for the weekly usage reset (or $C/z-go)"; fi
  until [ -f "$C/z-go" ] || [ "$(date +%s)" -ge "$RESET" ]; do sleep 60; done
  say "Version Z build starts"
  [ -d "$PL/builds/brief" ] || "$C/setup-build.sh" card-payments brief >> "$O/log" 2>&1
  "$C/card-lane.sh" card-payments brief
  say "Version Z build: $(cat "$C/runs/brief/state" 2>/dev/null)"
fi
[ "$(cat "$C/runs/brief/state" 2>/dev/null)" = DONE ] || { say "Version Z was not built to the end; not measured"; echo Z STOPPED; exit 1; }

# run <name> <pass> <port> <dir>
run(){ local name=$1 pass=$2 p=$3 d=$4 out="$O/$1-$2.json"
  [ -s "$out" ] && return 0
  flock 9; : > "$O/$name-$pass.agents"
  ( while :; do if pgrep -f "claude -p" >/dev/null; then echo 1; else echo 0; fi >> "$O/$name-$pass.agents"; sleep 30; done ) & local sampler=$!
  say "$name pass $pass start (load $(cut -d' ' -f1-3 /proc/loadavg); other containers: $(docker ps --format '{{.Names}}' | tr '\n' ' '))"
  (cd "$S" && timeout 9000 suite/run.sh --dir "$d" --project "cpm-$name" --port "$p" --out "$out" > "$O/$name-$pass.log" 2>&1) || say "$name pass $pass ended with an error or ran out of time"
  kill "$sampler" 2>/dev/null; wait "$sampler" 2>/dev/null
  say "$name pass $pass end: agents were working in $(grep -c 1 "$O/$name-$pass.agents" || true) of $(wc -l < "$O/$name-$pass.agents") half-minutes"
  flock -u 9; sleep 60; }

# the throwaway build once more, to show the machine measures as it did in the morning
run toy-split 3 8800 "$S/trials/toy-split"
[ -s "$O/toy-split-3.json" ] && node -e '
  const r=require(process.argv[1]).results, steps=l=>(l||[]).map(s=>s.rateAsked+":"+(s.notRun?"-":s.held===null?"?":s.held?"H":"x")).join(" ");
  console.log("toy-split-3.json | S1", steps(r.decisionsPerSecondHeld.ladder), "| S4", steps(r.busyShop.ladder), "| S5", JSON.stringify(r.growthWithCopies.highestStepHeld));
' "$O/toy-split-3.json" >> "$O/log" 2>&1
for pass in 1 2 3; do run brief "$pass" 8880 "$PL/builds/brief"; done
say "Version Z measured"; echo Z MEASURING DONE
