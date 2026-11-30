#!/usr/bin/env bash
# stage-b.sh: the card payments pilot, once the Munkee improvements (stage A) are in.
#   - the hidden test suite's author starts at once (METRICS.md first, for the owner)
#   - two architects that never see each other design the system: one in Mermaid with free notes, one in Munkee
#     with notes and Munkee's questions. Each may put questions to the owner once; a blind stand-in answers.
#   - each design is planned and built by fresh agents as soon as it exists.
# No measuring here. Waits out usage limits. Safe to start again.
set -u
C=/home/ash/github/munkee-setup/card; R=$C/runs; LOG=$C/log; mkdir -p "$R"
Q=/home/ash/github/munkee-setup/questions; D=/home/ash/github/munkee-setup/design; RA=$D/run-agent.sh
M=/home/ash/github/munkee; DEV=/home/ash/github/munkee-dev; LN=/home/ash/github/munkee-pilot-lanes; P=$M/pilots
pilot=card-payments; PL=$LN/$pilot; STUDIO=$PL/munkee-studio
export PATH=/home/ash/.nvm/versions/node/v24.21.0/bin:$PATH
say(){ echo "$(date '+%F %T') $*" >> "$LOG"; }
stop(){ say "STOPPED: $*"; echo "STAGE B STOPPED: $*"; exit 1; }
finished(){ grep -q -m1 -E "^[*#\` ]*(${ENDS:-DONE|BLOCKED})" "$1" 2>/dev/null; }
began(){ grep -q -m1 -E "^[*#\` ]*$2" "$R/$1.reply" 2>/dev/null; }
refused(){ node -e '
  const fs=require("fs");let j;try{j=JSON.parse(fs.readFileSync(process.argv[1]+".json","utf8"))}catch{process.exit(0)}
  const t=String(j.result??"");
  if(j.is_error&&(t.trim()===""||/limit|overload|rate|quota|capacity|credit|\b5\d\d\b/i.test(t)))process.exit(0);
  process.exit(1)' "$1"; }
lost(){ grep -q -i "no conversation found" "$1.json" "$1.err" 2>/dev/null; }
# agent <name> <role> <cwd> <prompt file> <minutes> [extra claude args...]
# A session file that is already there (and was not made here) is an earlier session to carry on in.
agent(){ local name=$1 role=$2 cwd=$3 prompt=$4 min=$5; shift 5
  local out="$R/$name" n tries=0
  [ -f "$out.done" ] && return 0
  { echo "Carry on with this task from where you are and finish it. Here it is again, in case it did not reach you whole:"; echo; cat "$prompt"; } > "$out.again.txt"
  n=$(ls "$out"-[0-9]*.time 2>/dev/null | wc -l)
  while :; do
    if [ "$n" -gt 0 ] && finished "$out-$n.txt"; then break; fi
    n=$((n + 1))
    if [ ! -f "$out.session" ]; then
      cat /proc/sys/kernel/random/uuid > "$out.session"; : > "$out.fresh"; say "$name start"
      "$RA" "$role" "$cwd" "$prompt" "$out-$n" "$min" --session-id "$(cat "$out.session")" "$@" >> "$LOG" 2>&1
    elif [ "$n" = 1 ]; then
      say "$name start, in its earlier session"
      "$RA" "$role" "$cwd" "$prompt" "$out-$n" "$min" --resume "$(cat "$out.session")" "$@" >> "$LOG" 2>&1
    else
      say "$name resume (file $n)"
      "$RA" "$role" "$cwd" "$out.again.txt" "$out-$n" "$min" --resume "$(cat "$out.session")" "$@" >> "$LOG" 2>&1
    fi
    if finished "$out-$n.txt"; then break; fi
    if refused "$out-$n"; then
      if lost "$out-$n" && [ -f "$out.fresh" ]; then rm -f "$out.session" "$out.fresh"; fi
      say "$name: the service refused or the session was cut off; waiting 30 minutes"; sleep 1800
    else
      tries=$((tries + 1)); if [ "$tries" -gt 5 ]; then say "$name gave up: six replies without an ending word"; return 1; fi
    fi
  done
  cp "$out-$n.txt" "$out.reply"; date > "$out.done"; say "$name finished: $(head -c 60 "$out.reply" | head -1)"; }
# arch <lane> <cwd> <prompt file> <minutes> [extra claude args...]: the architect, with one round of questions to the owner
arch(){ local lane=$1 cwd=$2 prompt=$3 min=$4; shift 4
  ( ENDS='DONE|BLOCKED|QUESTIONS'; agent "arch-$lane" fable "$cwd" "$prompt" "$min" "$@" )
  if began "arch-$lane" QUESTIONS; then
    local O=$PL/owner-$lane; mkdir -p "$O"
    if [ -s "$PL/$lane/questions-for-owner.md" ]; then
      cp "$P/GROUND_RULES.md" "$P/$pilot/BRIEF.md" "$P/$pilot/ROUTES.md" "$PL/$lane/questions-for-owner.md" "$O/"
      say "$lane architect asked the owner $(grep -c -E '^[0-9]+[.)]' "$O/questions-for-owner.md") questions"
      agent "owner-$lane" strong "$O" "$C/owner.txt" 40
    fi
    if [ -s "$O/answers-from-owner.md" ]; then cp "$O/answers-from-owner.md" "$PL/$lane/"; else echo "The owner gave no answers. Decide everything yourself." > "$PL/$lane/answers-from-owner.md"; fi
    [ -f "$R/arch2-$lane.session" ] || cp "$R/arch-$lane.session" "$R/arch2-$lane.session"
    agent "arch2-$lane" fable "$cwd" "$C/answers.txt" "$min" "$@"
  fi; }

# wait for stage A
until [ -f "$Q/done" ]; do
  if ! pgrep -f "questions/stage-a\.sh" >/dev/null; then sleep 30; [ -f "$Q/done" ] || { say "stage A ended without finishing; card payments not started"; echo "STAGE B NOT STARTED"; exit 1; }; fi
  sleep 60
done
say "stage B begins; Munkee is at $(git -C "$DEV" rev-parse --short HEAD)"

# what every agent of this pilot may see
for lane in mermaid munkee; do mkdir -p "$PL/$lane"; cp "$P/GROUND_RULES.md" "$P/$pilot/BRIEF.md" "$P/$pilot/ROUTES.md" "$PL/$lane/"; done
# the Munkee architect's own copy of Munkee, without the pilots
if [ ! -d "$STUDIO" ]; then
  git clone -q "$DEV" "$STUDIO" >> "$LOG" 2>&1 && (cd "$STUDIO" && git rm -r -q pilots && git commit -q -m "A copy without the pilots, for an architect") >> "$LOG" 2>&1 || stop "could not make the architect's copy of Munkee"
fi
sed -e "s|LANE|$PL/munkee|g" -e "s|STUDIO|$STUDIO|g" "$C/munkee-arch.txt" > "$R/munkee-arch.txt"

# the test suite's author
S=$PL/test-suite; mkdir -p "$S"; cp "$P/GROUND_RULES.md" "$P/TESTING.md" "$P/$pilot/BRIEF.md" "$P/$pilot/ROUTES.md" "$P/$pilot/CHECKS.md" "$C/LESSONS.md" "$S/"
( agent suite strong "$S" "$C/suite.txt" 240 ) &

# the Mermaid lane
( arch mermaid "$PL/mermaid" "$C/mermaid-arch.txt" 60
  if [ -s "$PL/mermaid/design/architecture.md" ]; then
    [ -d "$PL/builds/mermaid" ] || "$C/setup-build.sh" "$pilot" mermaid >> "$LOG" 2>&1
    "$C/card-lane.sh" "$pilot" mermaid; say "mermaid lane: $(cat "$R/mermaid/state" 2>/dev/null)"
  else say "mermaid lane not run: no drawing"; fi ) &

# the Munkee lane
( arch munkee "$STUDIO" "$R/munkee-arch.txt" 150 --add-dir "$PL/munkee"
  b=$PL/munkee/design/blueprint.json
  if [ -s "$b" ]; then
    (cd "$DEV/pilots/guardrails" && node apply.mjs "$b" > "$PL/munkee/design/guardrails.md" 2> "$R/apply.err") || say "munkee lane: applying the guardrails failed"
    [ -s "$PL/munkee/design/design-notes.md" ] || (cd "$DEV" && pnpm -s design-notes "$b" > "$PL/munkee/design/design-notes.md" 2>> "$R/apply.err") || say "munkee lane: the notes page could not be made"
  fi
  if [ -s "$b" ] && [ -s "$PL/munkee/design/guardrails.md" ] && [ -s "$PL/munkee/design/design-notes.md" ]; then
    [ -d "$PL/builds/munkee" ] || "$C/setup-build.sh" "$pilot" munkee >> "$LOG" 2>&1
    "$C/card-lane.sh" "$pilot" munkee; say "munkee lane: $(cat "$R/munkee/state" 2>/dev/null)"
  else say "munkee lane not run: the blueprint, the guardrails or the notes page is missing"; fi ) &
wait
date > "$C/done"; say "card payments: designs, builds and test suite finished"; echo CARD PAYMENTS BUILDS DONE
