#!/usr/bin/env bash
# setup-build.sh <pilot> <lane>: a fresh repository holding the brief, routes, ground rules, practice stand-in and that lane's design.
set -eu
pilot=$1; lane=$2; BASE=/home/ash/github/youtube-lanes/pilots; L=$BASE/$pilot/$lane; SRC=/home/ash/github/munkee-pilot-lanes/$pilot/$lane; P=/home/ash/github/munkee-pilots
test ! -e "$L"; mkdir -p "$L/practice" "$L/design"; cd "$L"; git init -q
cp "$P/GROUND_RULES.md" "$P/$pilot/BRIEF.md" "$P/$pilot/ROUTES.md" .
cp "$P/$pilot/practice/outside.mjs" practice/
cp -r "$SRC/design/." design/
printf 'node_modules/\ndist/\n.env\n' > .gitignore
git add -A && git -c user.name=Ash -c user.email=ash@localhost commit -q -m "start: brief, routes, ground rules and the design"
echo "$pilot $lane $(git rev-parse --short HEAD): $(git ls-files | tr '\n' ' ')"
