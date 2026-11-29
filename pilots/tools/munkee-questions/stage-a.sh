#!/usr/bin/env bash
# stage-a.sh: the Munkee improvements that come before the card payments pilot.
#   author: the guardrail author, in its earlier session, gives its rules the questions they raise
#   unit1 : notes on any piece, and any product name       (Opus, in the working copy munkee-dev)
#   unit2 : the questions inside Munkee                     (Opus)
#   unit3 : review                                          (Opus)
# Then the checks are run and the owner's checkout is fast-forwarded. Waits out usage limits. Safe to start again.
set -u
Q=/home/ash/github/munkee-setup/questions; R=$Q/runs; LOG=$Q/log; mkdir -p "$R"
D=/home/ash/github/munkee-setup/design; RA=$D/run-agent.sh
M=/home/ash/github/munkee; DEV=/home/ash/github/munkee-dev; LN=/home/ash/github/munkee-pilot-lanes; REF=$LN/munkee-ref
export PATH=/home/ash/.nvm/versions/node/v24.21.0/bin:$PATH
say(){ echo "$(date '+%F %T') $*" >> "$LOG"; }
stop(){ say "STOPPED: $*"; echo "STAGE A STOPPED: $*"; exit 1; }
finished(){ grep -q -m1 -E '^[*#` ]*(DONE|BLOCKED)' "$1" 2>/dev/null; }
ok(){ grep -q -m1 -E '^[*#` ]*DONE' "$R/$1.reply" 2>/dev/null; }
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
      tries=$((tries + 1)); if [ "$tries" -gt 5 ]; then say "$name gave up: six replies without DONE"; return 1; fi
    fi
  done
  cp "$out-$n.txt" "$out.reply"; date > "$out.done"; say "$name finished: $(head -c 60 "$out.reply" | head -1)"; }
commit_dev(){ # commit_dev <message> <path...>
  local msg=$1; shift
  (cd "$DEV" && git add -- "$@" && { git diff --cached --quiet || git commit -q -m "$msg

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>"; }) >> "$LOG" 2>&1; }

say "stage A begins"
# the briefs go into the working copy first, so that the reviewer can read them
if [ ! -f "$DEV/pilots/tools/munkee-questions/unit1.txt" ]; then
  mkdir -p "$DEV/pilots/tools/munkee-questions"
  cp "$Q/author.txt" "$Q/unit1.txt" "$Q/unit2.txt" "$Q/unit3.txt" "$Q/stage-a.sh" "$DEV/pilots/tools/munkee-questions/"
  commit_dev "Add the briefs for notes, product names and questions" pilots/tools/munkee-questions || stop "could not commit the briefs"
fi
[ -f "$R/author.session" ] || cp "$D/log.d/guardrails.session" "$R/author.session"

( agent author fable "$LN/guardrails" "$Q/author.txt" 90 --add-dir "$REF" ) &
( agent unit1 strong "$DEV" "$Q/unit1.txt" 180 ) &
wait
ok author || stop "the guardrail author did not finish the questions"
ok unit1 || stop "unit 1 did not finish"

# the rules, now with their questions, go into the working copy for unit 2
if [ ! -f "$R/rules-copied" ]; then
  for f in rules.json apply.mjs README.md catalogue.json sample test tools; do [ -e "$LN/guardrails/$f" ] && { rm -rf "$DEV/pilots/guardrails/$f"; cp -r "$LN/guardrails/$f" "$DEV/pilots/guardrails/"; }; done
  commit_dev "Guardrails gain the questions they raise" pilots/guardrails || stop "could not commit the rules"
  date > "$R/rules-copied"; say "rules with questions copied into the working copy"
fi

agent unit2 strong "$DEV" "$Q/unit2.txt" 240; ok unit2 || stop "unit 2 did not finish"
agent unit3 strong "$DEV" "$Q/unit3.txt" 180; ok unit3 || stop "unit 3 did not finish"

dirty=$(git -C "$DEV" status --porcelain | wc -l); [ "$dirty" = 0 ] || say "note: the working copy has $dirty uncommitted paths after the review"
(cd "$DEV" && taskset -c 8-11 pnpm check > "$R/check.log" 2>&1); rc=$?
[ "$rc" = 0 ] || stop "pnpm check fails in the working copy (see runs/check.log)"
say "pnpm check passes in the working copy at $(git -C "$DEV" rev-parse --short HEAD)"
if git -C "$M" pull -q --ff-only "$DEV" main >> "$LOG" 2>&1; then say "the owner's checkout is fast-forwarded to $(git -C "$M" rev-parse --short HEAD)"
else say "the owner's checkout could not be fast-forwarded; the work is in $DEV"; fi
date > "$Q/done"; say "stage A done"; echo STAGE A DONE
