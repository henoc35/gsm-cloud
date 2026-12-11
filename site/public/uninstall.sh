#!/bin/sh
# Navirack: one-line uninstall of the self-hosted panel.
#
#   Keep the data (reinstalling picks everything up again):
#     curl -fsSL https://navirack.example/uninstall.sh | sudo bash
#   Delete everything, data included (asks to type SUPPRIMER; a last database export is kept in /root):
#     curl -fsSL https://navirack.example/uninstall.sh | sudo bash -s -- --purge
#
# Hosted sites are never touched: their containers and volumes stay in place.
# Options are passed to "gsm uninstall" (--purge, --yes, --yes-delete-all-data, --no-final-backup).
set -eu

SRC=${NAVIRACK_SRC:-/opt/gsm-src}
GSM_HOME=${GSM_HOME:-/opt/gsm}

say() { printf '%s\n' "$*"; }
ok()  { printf '\033[32m✓\033[0m %s\n' "$*"; }
die() { printf '\033[31mError: %s\033[0m\n' "$*" >&2; exit 1; }

main() {
  [ "$(id -u)" = 0 ] || die "run as root: curl -fsSL <url>/uninstall.sh | sudo bash"
  if [ ! -t 0 ] && (: </dev/tty) 2>/dev/null; then exec </dev/tty; fi

  purge=0
  for a in "$@"; do [ "$a" = --purge ] && purge=1; done

  if [ -f "$GSM_HOME/stack.env" ] && command -v gsm >/dev/null 2>&1; then
    gsm uninstall "$@"
  else
    say "The Navirack panel is not installed here ($GSM_HOME/stack.env not found)."
  fi
  # Program files only: the sources are fetched again by install.sh.
  rm -rf "$SRC"
  if [ "$purge" = 1 ]; then rm -rf /etc/navirack; fi
  ok "Done."
}

main "$@"
