#!/usr/bin/env bash
# Starts or resumes one headless Claude Code session inside a build folder, so it has no Jeeves context.
# usage: run-agent.sh <builder|strong> <cwd> <prompt-file> <out-prefix> <timeout-minutes> [extra claude args...]
# Writes <out>.json (Claude Code's result record), <out>.txt (the agent's reply) and <out>.time.
set -u
role=$1; cwd=$2; prompt=$3; out=$4; tmin=$5; shift 5
pm=auto
case "$role" in
  builder) margs=(--model claude-opus-5-5); pm=bypassPermissions ;;  # owner, 2026-11-28: builders are always Opus, with full permissions
  strong) margs=(--model claude-opus-5-5 --effort high) ;;
  fable) case "$cwd" in */suite) margs=(--model claude-opus-5-5 --effort high) ;; *) margs=(--model claude-fable-5-2) ;; esac ;;
  *) echo "role must be builder, strong or fable" >&2; exit 2 ;;
esac
# Agents are held to 4 of the 12 processor cores, so that a build being measured at the same time keeps the rest.
export PATH=/home/ash/.nvm/versions/node/v24.21.0/bin:$PATH
export CLAUDE_CODE_DISABLE_AUTO_MEMORY=1
mkdir -p "$(dirname "$out")"
start=$(date +%s); date '+start %F %T' > "$out.time"
( cd "$cwd" && taskset -c 8-11 timeout "${tmin}m" claude -p "${margs[@]}" --permission-mode "$pm" --output-format json --allowedTools "Bash(npm:*)" "Bash(npx:*)" "Bash(node:*)" "Bash(git:*)" "Bash(docker:*)" --disallowedTools "WebSearch" "WebFetch" --settings /home/ash/github/youtube-lanes/tools/auto-mode-settings.json "$@" < "$prompt" > "$out.json" 2> "$out.err" )
code=$?
end=$(date +%s); { date '+end %F %T'; echo "exit $code"; echo "seconds $((end - start))"; } >> "$out.time"
node -e '
const fs=require("fs");const out=process.argv[1];let j;
try{j=JSON.parse(fs.readFileSync(out+".json","utf8"))}catch{console.log("NO RESULT RECORD (exit '"$code"')");process.exit(0)}
fs.writeFileSync(out+".txt",(j.result??"")+"\n");
console.log(["exit '"$code"'","seconds '"$((end - start))"'","turns "+j.num_turns,"error "+j.is_error,"denials "+(j.permission_denials??[]).length,"cost $"+(j.total_cost_usd??0).toFixed(2)].join(" | "));
' "$out"
