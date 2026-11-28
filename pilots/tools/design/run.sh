#!/usr/bin/env bash
# Design stage for the three Munkee pilots. No builds.
#   1. An agent reviews and revises the briefs, routes and checks; they are then frozen.
#   2. An agent that never sees the pilots writes generic guardrails from Munkee's catalogue.
#   3. For each pilot, two architects that never see each other draw a design: one in Mermaid, one in Munkee.
#   4. The guardrails are applied to each Munkee design; everything is collected in munkee-pilots/designs.
set -u
D=/home/ash/github/munkee-setup/design; P=/home/ash/github/munkee-pilots; LN=/home/ash/github/munkee-pilot-lanes; M=/home/ash/github/munkee; L=$D/log.d; mkdir -p "$L"
export PATH=/home/ash/.nvm/versions/node/v24.21.0/bin:$PATH
RA=$D/run-agent.sh
say(){ echo "$(date '+%F %T') $*" >> "$D/log"; }
finished(){ grep -q -m1 -E '^[*#` ]*(DONE|BLOCKED)' "$1" 2>/dev/null; }
refused(){ node -e '
  const fs=require("fs");let j;try{j=JSON.parse(fs.readFileSync(process.argv[1]+".json","utf8"))}catch{process.exit(0)}
  const t=String(j.result??"");
  if(j.is_error&&(t.trim()===""||/limit|overload|rate|quota|capacity|credit|\b5\d\d\b/i.test(t)))process.exit(0);
  process.exit(1)' "$1"; }
step(){ # step <name> <role> <cwd> <prompt file> <minutes> [extra claude args...]
  local name=$1 role=$2 cwd=$3 prompt=$4 min=$5; shift 5
  local out="$L/$name" n=1 waits=0 tries=0 sid
  [ -f "$out.done" ] && return 0
  sid=$(cat /proc/sys/kernel/random/uuid); echo "$sid" > "$out.session"; say "$name start"
  "$RA" "$role" "$cwd" "$prompt" "$out-1" "$min" --session-id "$sid" "$@" >> "$D/log" 2>&1
  until finished "$out-$n.txt"; do
    if refused "$out-$n"; then waits=$((waits + 1)); [ "$waits" -gt 16 ] && { say "$name gave up after refusals"; return 1; }; say "$name: the service refused or the session was cut off; waiting 30 minutes"; sleep 1800
    else tries=$((tries + 1)); [ "$tries" -gt 3 ] && { say "$name gave up: no DONE"; return 1; }; fi
    n=$((n + 1)); say "$name resume $n"
    "$RA" "$role" "$cwd" "$D/more.txt" "$out-$n" "$min" --resume "$sid" "$@" >> "$D/log" 2>&1
  done
  cp "$out-$n.txt" "$out.reply"; date > "$out.done"; say "$name done"; }
title(){ case "$1" in ride-dispatch) echo "Ride dispatch" ;; card-payments) echo "Card payments" ;; social-feed) echo "Social feed" ;; esac; }
PILOTS="ride-dispatch card-payments social-feed"
commit(){ (cd "$P" && git add -A && git -c user.name=Ash -c user.email=ash@localhost commit -q -m "$1

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>" 2>/dev/null) || true; }

# 1. review, then freeze
step review fable "$P" "$D/review.txt" 60 || { say "the review did not finish; stopping"; echo DESIGN STAGE STOPPED; exit 1; }
commit "Review and revise the pilot drafts"
for p in $PILOTS; do for lane in mermaid munkee; do mkdir -p "$LN/$p/$lane"; cp "$P/GROUND_RULES.md" "$P/$p/BRIEF.md" "$P/$p/ROUTES.md" "$LN/$p/$lane/"; done; done
say "briefs frozen at $(git -C "$P" rev-parse --short HEAD)"

# 2 and 3, three chains side by side
( step guardrails fable "$LN/guardrails" "$D/guardrails.txt" 90 --add-dir "$M" ) &
( for p in $PILOTS; do step "mermaid-$p" fable "$LN/$p/mermaid" "$D/mermaid-design.txt" 30; done ) &
for p in $PILOTS; do
  sed -e "s|LANE|$LN/$p/munkee|g" -e "s|PILOTNAME|$(title "$p")|g" "$D/munkee-design.txt" > "$L/munkee-$p.txt"
  step "munkee-$p" fable "$M" "$L/munkee-$p.txt" 100 --add-dir "$LN/$p/munkee" || say "munkee-$p did not finish"
done
wait

# 4. apply the guardrails, with one more round for kinds no guardrail matched
apply(){ : > "$L/unmatched-all.txt"; for p in $PILOTS; do b="$LN/$p/munkee/design/blueprint.json"; [ -s "$b" ] || { say "$p: no blueprint"; continue; }
  (cd "$LN/guardrails" && node apply.mjs "$b" > "$LN/$p/munkee/design/guardrails.md" 2> "$L/apply-$p.err") || say "$p: applying the guardrails failed"
  (cd "$LN/guardrails" && node apply.mjs "$b" --unmatched 2>/dev/null) > "$L/unmatched-$p.txt" || true; cat "$L/unmatched-$p.txt" >> "$L/unmatched-all.txt"; done; }
if [ -f "$LN/guardrails/apply.mjs" ]; then apply
  if [ -s "$L/unmatched-all.txt" ] && [ ! -f "$L/guardrails-extra.done" ]; then
    { echo "Designs drawn in Munkee use these kinds of piece, which no guardrail matched:"; echo; sort -u "$L/unmatched-all.txt"; echo
      echo "Read their definitions in the Munkee repository. Add guardrails for them by the same bar, or say in README.md why none is worth having. Change nothing else. Reply with the word DONE alone on the first line, then what you added."; } > "$L/guardrails-more.txt"
    say "guardrails: one more round for unmatched kinds"
    "$RA" fable "$LN/guardrails" "$L/guardrails-more.txt" "$L/guardrails-extra" 40 --resume "$(cat "$L/guardrails.session")" --add-dir "$M" >> "$D/log" 2>&1; date > "$L/guardrails-extra.done"; apply
  fi
else say "no guardrails were written"; fi

# collect
for p in $PILOTS; do for lane in mermaid munkee; do mkdir -p "$P/designs/$p/$lane"; cp -r "$LN/$p/$lane/design" "$LN/$p/$lane/decisions.md" "$P/designs/$p/$lane/" 2>/dev/null || true; done
  cp "$LN/$p/munkee/munkee-changes.md" "$P/designs/$p/munkee/" 2>/dev/null || true; done
mkdir -p "$P/guardrails"; cp -r "$LN/guardrails/rules.json" "$LN/guardrails/apply.mjs" "$LN/guardrails/README.md" "$LN/guardrails/sample" "$P/guardrails/" 2>/dev/null || true
commit "Designs from two blind architects per pilot, and generic guardrails"
say "design stage done"; echo DESIGN STAGE DONE
