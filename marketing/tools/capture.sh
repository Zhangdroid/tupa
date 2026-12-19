#!/bin/zsh
# Captures App Store screenshots from a Debug build in the simulator.
# Usage: [ONLY=<shot>] marketing/tools/capture.sh <simulator-udid> [languages...]
set -e
UDID=$1; shift
LANGS=($@); (( $#LANGS )) || LANGS=(en zh-Hans zh-Hant ja ko fr de es)
ROOT=${0:a:h:h}
typeset -A LOCALE=(en en_US zh-Hans zh_CN zh-Hant zh_TW ja ja_JP ko ko_KR fr fr_FR de de_DE es es_ES)
# name, wait in seconds, launch arguments
SHOTS=(
  "01|9|-TupaScenario day2 -TupaOpenTrip YES"
  "02|8|-TupaScenario before-1 -TupaOpenTrip YES -TupaDay 1"
  "03|15|-TupaScenario day2 -TupaOpenTrip YES -TupaPanel ideas"
  "04|8|-TupaScenario day2 -TupaOpenTrip YES -TupaPanel money"
  "05|8|-TupaScenario day1-morning -TupaOpenTrip YES -TupaDetails flight"
  "06|6|-TupaScenario many"
)
xcrun simctl status_bar $UDID override --time "9:41" --batteryState charged --batteryLevel 100 --cellularBars 4 --wifiBars 3
for lang in $LANGS; do
  mkdir -p $ROOT/raw/$lang
  for shot in $SHOTS; do
    name=${shot%%|*}; rest=${shot#*|}; wait=${rest%%|*}; args=${rest#*|}
    [[ -n "$ONLY" && "$ONLY" != "$name" ]] && continue
    xcrun simctl launch --terminate-running-process $UDID one.tupa.trip \
      -AppleLanguages "($lang)" -AppleLocale ${LOCALE[$lang]} ${=args} >/dev/null
    sleep $wait
    xcrun simctl io $UDID screenshot $ROOT/raw/$lang/$name.png >/dev/null 2>&1
    echo "$lang $name"
  done
done
