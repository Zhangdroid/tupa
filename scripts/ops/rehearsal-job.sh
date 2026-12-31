#!/bin/sh
# Linux timer entry point. Share the backup lock but never stop the service.
set -eu
umask 077
case "${XDG_RUNTIME_DIR:-}" in /*) ;; *) exit 2 ;; esac
case "${TUPA_MAX_BACKUP_AGE_HOURS:-}" in ''|0*|*[!0-9]*) exit 2 ;; esac
case "${TUPA_REHEARSAL_SOURCE:-}" in
  vault) set -- --vault-latest ;;
  archives)
    case "${TUPA_ARCHIVE_DIR:-}" in /*) ;; *) exit 2 ;; esac
    set -- --latest-archive "$TUPA_ARCHIVE_DIR" ;;
  *) exit 2 ;;
esac
exec 9>"$XDG_RUNTIME_DIR/tupa-backup.lock"
flock -n 9 || exit 1
if [ "$TUPA_REHEARSAL_SOURCE" = vault ] && [ -n "${TUPA_RECOVERY_STATUS:-}" ]; then
  exec node "$(dirname "$0")/care.mjs" drill
fi
exec node "$(dirname "$0")/../tupa.mjs" rehearse "$@" --max-age-hours "$TUPA_MAX_BACKUP_AGE_HOURS"
