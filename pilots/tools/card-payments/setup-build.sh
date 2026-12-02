#!/usr/bin/env bash
# setup-build.sh <pilot> <lane>: a fresh repository holding the brief, routes, ground rules, practice stand-in and that lane's design.
set -eu
pilot=$1; lane=$2; LN=/home/ash/github/munkee-pilot-lanes; L=$LN/$pilot/builds/$lane; SRC=$LN/$pilot/$lane; P=/home/ash/github/munkee/pilots; RD=/home/ash/github/munkee-setup/card
test ! -e "$L"; mkdir -p "$L/practice"; cd "$L"; git init -q
cp "$P/GROUND_RULES.md" "$P/$pilot/BRIEF.md" "$P/$pilot/ROUTES.md" .
cp "$RD/outside.mjs" practice/
msg="start: brief, routes, ground rules and the design"
if [ "$lane" = brief ]; then msg="start: brief, routes and ground rules"  # Version Z: no design; the planner decides the architecture
else mkdir -p design; cp -r "$SRC/design/." design/; fi
printf 'node_modules/\ndist/\n.env\n' > .gitignore
git add -A && git -c user.name=Ash -c user.email=ash@localhost commit -q -m "$msg"
echo "$pilot $lane $(git rev-parse --short HEAD): $(git ls-files | tr '\n' ' ')"
