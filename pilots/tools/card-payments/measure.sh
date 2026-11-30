#!/usr/bin/env bash
# measure.sh: the card payments measurements (rules in munkee pilots/card-payments/ANALYSIS.md).
#   1. once both builds are finished, the test suite's throwaway build (toy-split) twice, to see whether
#      the ladders agree with themselves on an idle machine;
#   2. each build three times, taking turns (munkee mermaid / mermaid munkee / munkee mermaid).
# One measured run at a time (measure.flock); each run records whether any agent was working meanwhile.
# Spends no tokens. Safe to start again: a run whose result file exists is skipped.
set -u
C=/home/ash/github/munkee-setup/card; PL=/home/ash/github/munkee-pilot-lanes/card-payments
S=$PL/test-suite; O=$PL/results; mkdir -p "$O"
export PATH=/home/ash/.nvm/versions/node/v24.21.0/bin:$PATH
say(){ echo "$(date '+%F %T') $*" >> "$O/log"; }
port(){ case "$1" in toy-split) echo 8800 ;; mermaid) echo 8840 ;; munkee) echo 8860 ;; esac; }
dir(){ case "$1" in toy-split) echo "$S/trials/toy-split" ;; *) echo "$PL/builds/$1" ;; esac; }
exec 9> /home/ash/github/youtube-lanes/runs/measure.flock

until [ -f "$C/done" ]; do
  pgrep -f "card/stage-b\.sh" >/dev/null || { sleep 30; [ -f "$C/done" ] || { say "stage B ended without finishing; not measuring"; echo CARD MEASURING STOPPED; exit 1; }; }
  sleep 60
done
say "builds finished: munkee $(cat "$C/runs/munkee/state" 2>/dev/null), mermaid $(cat "$C/runs/mermaid/state" 2>/dev/null)"

# run <name> <pass>
run(){ local name=$1 pass=$2 out="$O/$1-$2.json" p; p=$(port "$1")
  [ -s "$out" ] && return 0
  case "$name" in toy-split) ;; *) [ "$(cat "$C/runs/$name/state" 2>/dev/null)" = DONE ] || { say "$name was not built to the end; not measured"; return 0; } ;; esac
  flock 9; : > "$O/$name-$pass.agents"
  ( while :; do if pgrep -f "claude -p" >/dev/null; then echo 1; else echo 0; fi >> "$O/$name-$pass.agents"; sleep 30; done ) & local sampler=$!
  say "$name pass $pass start (load $(cut -d' ' -f1-3 /proc/loadavg); other containers: $(docker ps --format '{{.Names}}' | tr '\n' ' '))"
  (cd "$S" && timeout 9000 suite/run.sh --dir "$(dir "$name")" --project "cpm-$name" --port "$p" --out "$out" > "$O/$name-$pass.log" 2>&1) || say "$name pass $pass ended with an error or ran out of time"
  kill "$sampler" 2>/dev/null; wait "$sampler" 2>/dev/null
  say "$name pass $pass end: agents were working in $(grep -c 1 "$O/$name-$pass.agents" || true) of $(wc -l < "$O/$name-$pass.agents") half-minutes"
  flock -u 9; sleep 60; }

run toy-split 1; run toy-split 2
for f in "$O/toy-split-1.json" "$O/toy-split-2.json"; do
  [ -s "$f" ] && node -e '
    const r=require(process.argv[1]).results, steps=l=>(l||[]).map(s=>s.rateAsked+":"+(s.notRun?"-":s.held===null?"?":s.held?"H":"x")).join(" ");
    console.log(process.argv[1].split("/").pop(), "| S1", steps(r.decisionsPerSecondHeld.ladder), "| S4", steps(r.busyShop.ladder), "| S5", JSON.stringify(r.growthWithCopies.highestStepHeld));
  ' "$f" >> "$O/log" 2>&1
done
say "toy-split runs done; see their ladders above. Now the builds."

for pass in 1 2 3; do
  if [ "$pass" = 2 ]; then order="mermaid munkee"; else order="munkee mermaid"; fi
  for lane in $order; do run "$lane" "$pass"; done
done
say "card payments measured"; echo CARD MEASURING DONE
