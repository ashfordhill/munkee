#!/usr/bin/env bash
# Ride dispatch: the two builds and the test suite. No measuring.
#   - waits for the reviewed briefs to be frozen, then adds the wiring rule for outside parties and the practice stand-in
#   - a suite author, who never sees a build, writes the hidden suite (METRICS.md first, for the owner)
#   - each lane is planned and built as soon as its design exists: mermaid (its architect's drawing), munkee (export plus guardrails)
set -u
RD=/home/ash/github/munkee-setup/ride; D=/home/ash/github/munkee-setup/design; DL=$D/log.d; P=/home/ash/github/munkee-pilots
LN=/home/ash/github/munkee-pilot-lanes; BASE=/home/ash/github/youtube-lanes/pilots; pilot=ride-dispatch; RA=$D/run-agent.sh
export PATH=/home/ash/.nvm/versions/node/v24.21.0/bin:$PATH
say(){ echo "$(date '+%F %T') $*" >> "$RD/log"; }
finished(){ grep -q -m1 -E '^[*#` ]*(DONE|BLOCKED)' "$1" 2>/dev/null; }
refused(){ node -e '
  const fs=require("fs");let j;try{j=JSON.parse(fs.readFileSync(process.argv[1]+".json","utf8"))}catch{process.exit(0)}
  const t=String(j.result??"");
  if(j.is_error&&(t.trim()===""||/limit|overload|rate|quota|capacity|credit|\b5\d\d\b/i.test(t)))process.exit(0);
  process.exit(1)' "$1"; }
agent(){ # agent <name> <role> <cwd> <prompt file> <minutes>
  local name=$1 role=$2 cwd=$3 prompt=$4 min=$5 out="$RD/runs/$1" n=1 waits=0 tries=0 sid
  [ -f "$out.done" ] && return 0
  sid=$(cat /proc/sys/kernel/random/uuid); echo "$sid" > "$out.session"; say "$name start"
  "$RA" "$role" "$cwd" "$prompt" "$out-1" "$min" --session-id "$sid" >> "$RD/log" 2>&1
  until finished "$out-$n.txt"; do
    if refused "$out-$n"; then waits=$((waits + 1)); [ "$waits" -gt 16 ] && { say "$name gave up after refusals"; return 1; }; say "$name: the service refused or the session was cut off; waiting 30 minutes"; sleep 1800
    else tries=$((tries + 1)); [ "$tries" -gt 3 ] && { say "$name gave up: no DONE"; return 1; }; fi
    n=$((n + 1)); say "$name resume $n"
    "$RA" "$role" "$cwd" "$D/more.txt" "$out-$n" "$min" --resume "$sid" >> "$RD/log" 2>&1
  done
  cp "$out-$n.txt" "$out.reply"; date > "$out.done"; say "$name done"; }

until grep -q "briefs frozen" "$D/log" 2>/dev/null; do grep -q "did not finish; stopping" "$D/log" 2>/dev/null && { say "the briefs were never frozen"; echo RIDE DISPATCH STOPPED; exit 1; }; sleep 30; done
sleep 5
grep -q '^## Outside parties' "$P/GROUND_RULES.md" || cat "$RD/outside-rules.md" >> "$P/GROUND_RULES.md"
mkdir -p "$P/$pilot/practice"; cp "$RD/outside.mjs" "$P/$pilot/practice/outside.mjs"
(cd "$P" && git add -A && git -c user.name=Ash -c user.email=ash@localhost commit -q -m "Say how builds reach outside parties, and add a practice stand-in

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>" 2>/dev/null) || true
say "ground rules amended; kit files ready at $(git -C "$P" rev-parse --short HEAD)"

S=$BASE/$pilot/suite; mkdir -p "$S"; cp "$P/GROUND_RULES.md" "$P/TESTING.md" "$P/$pilot/BRIEF.md" "$P/$pilot/ROUTES.md" "$P/$pilot/CHECKS.md" "$S/"
( agent suite fable "$S" "$RD/suite.txt" 240 ) &

( until [ -f "$DL/mermaid-$pilot.done" ]; do sleep 30; done
  if [ -s "$LN/$pilot/mermaid/design/architecture.md" ]; then "$RD/setup-build.sh" "$pilot" mermaid >> "$RD/log" 2>&1 && "$RD/pilot-lane.sh" "$pilot" mermaid; say "mermaid lane: $(cat "$RD/runs/mermaid/state" 2>/dev/null)"
  else say "mermaid lane not run: no drawing"; fi ) &

( until grep -q -E "design stage done" "$D/log" 2>/dev/null; do pgrep -f "munkee-setup/design/run.sh" >/dev/null || { sleep 20; grep -q "design stage done" "$D/log" || break; }; sleep 30; done
  if [ -s "$LN/$pilot/munkee/design/blueprint.json" ] && [ -s "$LN/$pilot/munkee/design/guardrails.md" ]; then "$RD/setup-build.sh" "$pilot" munkee >> "$RD/log" 2>&1 && "$RD/pilot-lane.sh" "$pilot" munkee; say "munkee lane: $(cat "$RD/runs/munkee/state" 2>/dev/null)"
  else say "munkee lane not run: the design or its guardrails are missing"; fi ) &
wait
date > "$RD/done"; say "ride dispatch: builds and suite finished"; echo RIDE DISPATCH BUILDS DONE
