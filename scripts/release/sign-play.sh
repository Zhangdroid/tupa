#!/usr/bin/env bash
# Run on a clean runner after Gradle has finished. Only the upload key belongs here.
set -euo pipefail
umask 077
key="$(mktemp "$RUNNER_TEMP/play.XXXXXXXX")"
trap 'rm -f "$key"' EXIT
printf '%s' "$PLAY_UPLOAD_P12" | base64 --decode > "$key"
unset PLAY_UPLOAD_P12
fingerprint=$(keytool -exportcert -alias "$PLAY_UPLOAD_ALIAS" -keystore "$key" -storepass:env PLAY_UPLOAD_PASSWORD | openssl dgst -sha256 -r)
[[ "$fingerprint" == c5cae769ca5fdbc756a327db894b6ccdb05e5df007322f6db27fb8ed38db628f* ]] || {
  echo "Unexpected Play upload certificate" >&2
  exit 1
}
jarsigner -keystore "$key" -storepass:env PLAY_UPLOAD_PASSWORD -signedjar "$2" "$1" "$PLAY_UPLOAD_ALIAS"
jarsigner -verify -strict -keystore "$key" -storepass:env PLAY_UPLOAD_PASSWORD "$2" "$PLAY_UPLOAD_ALIAS"
