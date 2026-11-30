#!/usr/bin/env bash
# card-lane.sh <pilot> <lane>: the planner writes the plan, then one fresh builder builds each slice. No reviews, no answers.
# Waits out refusals by the service (usage limits). Safe to start again: finished steps are skipped.
set -u
pilot=$1; lane=$2
YL=/home/ash/github/youtube-lanes; RD=/home/ash/github/munkee-setup/card; L=/home/ash/github/munkee-pilot-lanes/$pilot/builds/$lane; R=$RD/runs/$lane; mkdir -p "$R"
export PATH=/home/ash/.nvm/versions/node/v24.21.0/bin:$PATH
case "$lane" in munkee) port=8551;; mermaid) port=8562;; brief) port=8573;; *) exit 2;; esac
proj="$pilot-$lane"
log(){ echo "$(date '+%F %T') $*" >> "$R/status.log"; }
refused(){ # a run that hit its own time limit (exit 124, no record) was not refused: resume it at once
  if [ ! -s "$1.json" ] && grep -q "^exit 124" "$1.time" 2>/dev/null; then return 1; fi
  node -e '
  const fs=require("fs");let j;try{j=JSON.parse(fs.readFileSync(process.argv[1]+".json","utf8"))}catch{process.exit(0)}
  const t=String(j.result??"");
  if(j.is_error&&(t.trim()===""||/limit|overload|rate|quota|capacity|credit|\b5\d\d\b/i.test(t)))process.exit(0);
  process.exit(1)' "$1"; }
lost(){ grep -q -i "no conversation found" "$1.json" "$1.err" 2>/dev/null; }
step(){ # step <name> <role> <minutes> <prompt file> <tag when done> [file that must exist]
  local name=$1 role=$2 mins=$3 prompt=$4 tag=$5 need=${6:-}
  git -C "$L" rev-parse -q --verify "refs/tags/$tag" >/dev/null && return 0
  git -C "$L" rev-parse -q --verify "refs/tags/$name-start" >/dev/null || git -C "$L" tag "$name-start"
  local start n tries=0 waits=0 fresh=0 said dirty
  start=$(git -C "$L" rev-parse "$name-start"); n=$(ls "$R"/$name-[0-9]*.time 2>/dev/null | wc -l)
  [ -f "$R/$name.session" ] || fresh=1
  while :; do
    if [ "$fresh" = 1 ]; then
      cat /proc/sys/kernel/random/uuid > "$R/$name.session"; n=$((n + 1)); log "$name start (file $n)"
      "/home/ash/github/munkee-setup/design/run-agent.sh" "$role" "$L" "$prompt" "$R/$name-$n" "$mins" --session-id "$(cat "$R/$name.session")" >> "$R/status.log" 2>&1; fresh=0
    fi
    said=$(grep -m1 -o -E '^(SUBMITTED|QUESTION:|BLOCKED)' "$R/$name-$n.txt" 2>/dev/null || true)
    dirty=$(git -C "$L" status --porcelain | wc -l)
    if [ "$said" = SUBMITTED ] && [ "$dirty" = 0 ] && [ "$(git -C "$L" rev-parse HEAD)" != "$start" ] && { [ -z "$need" ] || [ -s "$L/$need" ]; }; then break; fi
    if [ "$n" -ge 1 ] && refused "$R/$name-$n"; then
      waits=$((waits + 1)); if [ "$waits" -gt 400 ]; then log "$name: the service kept refusing"; return 1; fi
      log "$name: the service refused; waiting 30 minutes (wait $waits)"; sleep 1800
      if lost "$R/$name-$n" || { [ "$(git -C "$L" rev-parse HEAD)" = "$start" ] && [ "$dirty" = 0 ] && [ ! -s "$R/$name-$n.txt" ]; }; then fresh=1; continue; fi
    else
      tries=$((tries + 1)); if [ "$tries" -gt 4 ]; then log "$name: gave up after 4 resumes"; return 1; fi
      if lost "$R/$name-$n"; then fresh=1; continue; fi
    fi
    n=$((n + 1)); cp "$YL/tools/nudge.txt" "$R/$name-$n.prompt.txt"; log "$name resume (file $n; reply began: ${said:-nothing}; uncommitted files: $dirty)"
    "/home/ash/github/munkee-setup/design/run-agent.sh" "$role" "$L" "$R/$name-$n.prompt.txt" "$R/$name-$n" 60 --resume "$(cat "$R/$name.session")" >> "$R/status.log" 2>&1
  done
  git -C "$L" tag "$tag"; log "$name submitted $(git -C "$L" rev-parse --short HEAD); decisions so far $(grep -c '^- ' "$L/decisions.md" 2>/dev/null || echo 0)"
  (cd "$L" && PORT=$port docker compose -p "$proj" down --timeout 5 >/dev/null 2>&1 || true)
}
echo RUNNING > "$R/state"
[ -f "$R/plan.prompt.txt" ] || node "$RD/card-prompt.mjs" plan "$pilot" "$lane" > "$R/plan.prompt.txt"
step plan strong 60 "$R/plan.prompt.txt" plan-submit slices.txt || { echo "STOPPED at plan" > "$R/state"; exit 1; }
total=$(grep -c . "$L/slices.txt"); [ "$total" -gt 6 ] && total=6
for N in $(seq 1 "$total"); do
  [ -f "$R/slice-$N.prompt.txt" ] || node "$RD/card-prompt.mjs" slice "$pilot" "$lane" "$N" "$total" "$(git -C "$L" rev-parse HEAD)" > "$R/slice-$N.prompt.txt"
  step "slice-$N" builder 120 "$R/slice-$N.prompt.txt" "slice-$N-submit" || { echo "STOPPED at slice $N" > "$R/state"; exit 1; }
done
echo DONE > "$R/state"; log "lane done ($total slices)"
