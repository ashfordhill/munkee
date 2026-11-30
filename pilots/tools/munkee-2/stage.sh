#!/usr/bin/env bash
# stage.sh: Munkee 2.0 (owner, 2026-11-30), in the working copy munkee-dev, one unit after another (Opus builders):
#   unit1 questions · unit2 database settings and growth-ceiling marks · unit3 product lists and drawing gaps · unit4 review
# Then the checks, and the owner's checkout is fast-forwarded. Holds the measuring lock throughout, so no measured run
# overlaps this work. Waits out usage limits. Safe to start again.
set -u
Q=/home/ash/github/munkee-setup/m2; R=$Q/runs; LOG=$Q/log; mkdir -p "$R"
RA=/home/ash/github/munkee-setup/design/run-agent.sh
M=/home/ash/github/munkee; DEV=/home/ash/github/munkee-dev
export PATH=/home/ash/.nvm/versions/node/v24.21.0/bin:$PATH
say(){ echo "$(date '+%F %T') $*" >> "$LOG"; }
stop(){ say "STOPPED: $*"; echo "MUNKEE 2.0 STOPPED: $*"; exit 1; }
finished(){ grep -q -m1 -E '^[*#` ]*(DONE|BLOCKED)' "$1" 2>/dev/null; }
ok(){ grep -q -m1 -E '^[*#` ]*DONE' "$R/$1.reply" 2>/dev/null; }
refused(){ # a run that hit its own time limit (exit 124, no record) was not refused
  if [ ! -s "$1.json" ] && grep -q "^exit 124" "$1.time" 2>/dev/null; then return 1; fi
  node -e '
  const fs=require("fs");let j;try{j=JSON.parse(fs.readFileSync(process.argv[1]+".json","utf8"))}catch{process.exit(0)}
  const t=String(j.result??"");
  if(j.is_error&&(t.trim()===""||/limit|overload|rate|quota|capacity|credit|\b5\d\d\b/i.test(t)))process.exit(0);
  process.exit(1)' "$1"; }
lost(){ grep -q -i "no conversation found" "$1.json" "$1.err" 2>/dev/null; }
agent(){ local name=$1 role=$2 cwd=$3 prompt=$4 min=$5; shift 5
  local out="$R/$name" n tries=0
  [ -f "$out.done" ] && return 0
  { echo "Carry on with this task from where you are and finish it. Here it is again, in case it did not reach you whole:"; echo; cat "$prompt"; } > "$out.again.txt"
  n=$(ls "$out"-[0-9]*.time 2>/dev/null | wc -l)
  while :; do
    if [ "$n" -gt 0 ] && finished "$out-$n.txt"; then break; fi
    n=$((n + 1))
    if [ ! -f "$out.session" ]; then
      cat /proc/sys/kernel/random/uuid > "$out.session"; say "$name start"
      "$RA" "$role" "$cwd" "$prompt" "$out-$n" "$min" --session-id "$(cat "$out.session")" "$@" >> "$LOG" 2>&1
    else
      say "$name resume (file $n)"
      "$RA" "$role" "$cwd" "$out.again.txt" "$out-$n" 90 --resume "$(cat "$out.session")" "$@" >> "$LOG" 2>&1
    fi
    if finished "$out-$n.txt"; then break; fi
    if refused "$out-$n"; then
      if lost "$out-$n"; then rm -f "$out.session"; fi
      say "$name: the service refused or the session was cut off; waiting 30 minutes"; sleep 1800
    else
      tries=$((tries + 1)); if [ "$tries" -gt 5 ]; then say "$name gave up: six replies without DONE"; return 1; fi
    fi
  done
  cp "$out-$n.txt" "$out.reply"; date > "$out.done"; say "$name finished: $(head -c 60 "$out.reply" | head -1)"; }

exec 9> /home/ash/github/youtube-lanes/runs/measure.flock
say "Munkee 2.0 waits for the measuring lock"; flock 9; say "Munkee 2.0 begins, holding the measuring lock"
# the briefs go into the working copy first, so that the reviewer can read them
if [ ! -f "$DEV/pilots/tools/munkee-2/unit1.txt" ]; then
  mkdir -p "$DEV/pilots/tools/munkee-2"
  cp "$Q/questions-source.md" "$Q/unit1.txt" "$Q/unit2.txt" "$Q/unit3.txt" "$Q/unit4.txt" "$Q/stage.sh" "$DEV/pilots/tools/munkee-2/"
  (cd "$DEV" && git add pilots/tools/munkee-2 && git commit -q -m "Add the briefs for Munkee 2.0

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>") >> "$LOG" 2>&1 || stop "could not commit the briefs"
fi
for u in unit1 unit2 unit3 unit4; do agent "$u" builder "$DEV" "$Q/$u.txt" 240; ok "$u" || stop "$u did not finish"; done

dirty=$(git -C "$DEV" status --porcelain | wc -l); [ "$dirty" = 0 ] || say "note: the working copy has $dirty uncommitted paths after the review"
(cd "$DEV" && taskset -c 8-11 pnpm check > "$R/check.log" 2>&1); rc=$?
[ "$rc" = 0 ] || stop "pnpm check fails in the working copy (see runs/check.log)"
say "pnpm check passes in the working copy at $(git -C "$DEV" rev-parse --short HEAD)"
if git -C "$M" pull -q --ff-only "$DEV" main >> "$LOG" 2>&1; then say "the owner's checkout is fast-forwarded to $(git -C "$M" rev-parse --short HEAD)"
else say "the owner's checkout could not be fast-forwarded; the work is in $DEV"; fi
date > "$Q/done"; say "Munkee 2.0 done"; echo MUNKEE 2.0 DONE
