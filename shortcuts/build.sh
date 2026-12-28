#!/bin/sh
# Apple receives the empty template for validation. Never sign a configured copy.
set -eu
cd "$(dirname "$0")"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
plutil -convert binary1 -o "$tmp/An Cashloop senden.shortcut" workflow.json
for index in 0 1; do
  test -z "$(plutil -extract "WFWorkflowActions.$index.WFWorkflowActionParameters.WFTextActionText" raw "$tmp/An Cashloop senden.shortcut")"
done
shortcuts sign --mode anyone --input "$tmp/An Cashloop senden.shortcut" --output "$tmp/signed.shortcut"
test -s "$tmp/signed.shortcut"
mv "$tmp/signed.shortcut" "../cashloop/static/An Cashloop senden.shortcut"
