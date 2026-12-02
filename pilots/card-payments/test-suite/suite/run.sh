#!/usr/bin/env bash
# suite/run.sh --dir <build folder> --project <compose project> --port <host port> --out <result.json> [--only t1,t2]
# Brings the build up from nothing, runs every test, writes the result file, and brings the build down
# with its volumes whatever happens. Uses host ports <port> .. <port+2> (within <port> .. <port+19>).
set -u
export PATH=/home/ash/.nvm/versions/node/v24.21.0/bin:$PATH
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT=""
ARGS=("$@")
while [ $# -gt 0 ]; do case "$1" in --project) PROJECT="$2"; shift 2;; *) shift;; esac; done
if [ -z "$PROJECT" ]; then echo "usage: run.sh --dir <build> --project <name> --port <port> --out <result.json>" >&2; exit 2; fi
sweep() {
  for p in "$PROJECT" "$PROJECT-calib"; do
    ids=$(docker ps -aq --filter "label=com.docker.compose.project=$p"); [ -n "$ids" ] && docker rm -f -v $ids >/dev/null 2>&1
    vols=$(docker volume ls -q --filter "label=com.docker.compose.project=$p"); [ -n "$vols" ] && docker volume rm -f $vols >/dev/null 2>&1
    nets=$(docker network ls -q --filter "label=com.docker.compose.project=$p"); [ -n "$nets" ] && docker network rm $nets >/dev/null 2>&1
  done
  return 0
}
trap 'kill $NODE_PID 2>/dev/null; wait $NODE_PID 2>/dev/null; sweep' EXIT
trap 'kill -TERM $NODE_PID 2>/dev/null' INT TERM
node --max-old-space-size=16000 "$HERE/lib/main.mjs" "${ARGS[@]}" &
NODE_PID=$!
wait $NODE_PID
CODE=$?
exit $CODE
