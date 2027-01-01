#!/usr/bin/env bash
# The phone build and the separate screenshot run must address the very same archive.
set -euo pipefail
case "$1" in
  ios) prefix=iphone; inputs=('apps/*/ios/*' packages/apple packages/shared) ;;
  android) prefix=android; inputs=('apps/*/android/*' packages) ;;
  *) exit 1 ;;
esac
made=$(git ls-files -s "${inputs[@]}" 'apps/*/shared/*' packages/design .nvmrc | shasum -a 256 | cut -c1-20)
echo "key=$prefix-apps-$made"
