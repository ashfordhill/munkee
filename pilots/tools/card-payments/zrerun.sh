#!/usr/bin/env bash
# zrerun.sh: one more measured run of Version Z (pass 4). Its second run was disturbed: steps failed below steps that
# held, while the coordinator was copying repositories and rendering a diagram and the owner was using the machine.
# Runs when the Munkee 2.0 lane's build is done, inside that lane's measuring window, under the measuring lock.
set -u
C=/home/ash/github/munkee-setup/card; PL=/home/ash/github/munkee-pilot-lanes/card-payments; S=$PL/test-suite; O=$PL/results
export PATH=/home/ash/.nvm/versions/node/v24.21.0/bin:$PATH
until [ "$(cat "$C/runs/munkee2/state" 2>/dev/null)" = DONE ] || ! pgrep -f "m2/lane\.sh" >/dev/null; do sleep 60; done
exec 9> /home/ash/github/youtube-lanes/runs/measure.flock
out=$O/brief-4.json; [ -s "$out" ] && exit 0
flock 9; : > "$O/brief-4.agents"
( while :; do if pgrep -f "claude -p" >/dev/null; then echo 1; else echo 0; fi >> "$O/brief-4.agents"; sleep 30; done ) & sampler=$!
echo "$(date '+%F %T') brief pass 4 start (load $(cut -d' ' -f1-3 /proc/loadavg); other containers: $(docker ps --format '{{.Names}}' | tr '\n' ' '))" >> "$O/log"
(cd "$S" && timeout 9000 suite/run.sh --dir "$PL/builds/brief" --project cpm-brief --port 8880 --out "$out" > "$O/brief-4.log" 2>&1) || echo "$(date '+%F %T') brief pass 4 ended with an error or ran out of time" >> "$O/log"
kill "$sampler" 2>/dev/null; wait "$sampler" 2>/dev/null
echo "$(date '+%F %T') brief pass 4 end: agents were working in $(grep -c 1 "$O/brief-4.agents" || true) of $(wc -l < "$O/brief-4.agents") half-minutes" >> "$O/log"
flock -u 9; echo Z PASS 4 DONE
