#!/usr/bin/env bash
# Run on a clean runner after Gradle has finished. Only the upload key belongs here.
set -euo pipefail
umask 077
key="$(mktemp "$RUNNER_TEMP/trip.XXXXXXXX")"
trap 'rm -f "$key"' EXIT
printf '%s' "$TRIP_UPLOAD_P12" | base64 --decode > "$key"
unset TRIP_UPLOAD_P12
fingerprint=$(keytool -exportcert -alias trip-upload -keystore "$key" -storepass:env TRIP_UPLOAD_PASSWORD | openssl dgst -sha256 -r)
[[ "$fingerprint" == c5cae769ca5fdbc756a327db894b6ccdb05e5df007322f6db27fb8ed38db628f* ]] || {
  echo "Unexpected Trip upload certificate" >&2
  exit 1
}
jarsigner -keystore "$key" -storepass:env TRIP_UPLOAD_PASSWORD -signedjar "$2" "$1" trip-upload
jarsigner -verify -strict -keystore "$key" -storepass:env TRIP_UPLOAD_PASSWORD "$2" trip-upload
