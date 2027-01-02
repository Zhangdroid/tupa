#!/bin/sh
# Run as the operator of the tupa user service from a timer or cron.
set -eu
umask 077
: "${TUPA_DATA:?Set the absolute installation directory}"
case "$TUPA_DATA" in /*) ;; *) exit 2;; esac
case "${TUPA_OBJECTS:-default}" in
  default) operation=save ;;
  s3 | b2 | ovh) operation=save-s3 ;;
  *) exit 2 ;;
esac
command -v restic >/dev/null
command -v node >/dev/null
exec 9>"${XDG_RUNTIME_DIR:?}/tupa-backup.lock"
flock -n 9 || exit 1
if [ -n "${TUPA_BACKUP_PLAN:-}" ]; then
  exec node "$(dirname "$0")/backups.mjs" tick --systemd-user
fi
test -n "${RESTIC_REPOSITORY:-}" && test -r "${RESTIC_PASSWORD_FILE:-}" || exit 2
script=$(dirname "$0")/vault.mjs
if [ -n "${TUPA_RECOVERY_STATUS:-}" ]; then script=$(dirname "$0")/care.mjs; fi
test -f "$script"
state=$(systemctl --user show tupa.service -p ActiveState --value)
resume() {
  status=$?
  trap - EXIT HUP INT TERM
  systemctl --user start tupa.service || exit 1
  exit "$status"
}
case "$state" in
  active)
    trap resume EXIT
    trap 'exit 1' HUP INT TERM
    systemctl --user stop tupa.service ;;
  inactive) ;;
  *) exit 1 ;;
esac
test "$(systemctl --user show tupa.service -p ActiveState --value)" = inactive
node "$script" "$operation" "$TUPA_DATA"
