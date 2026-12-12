#!/bin/sh
# Navirack: one-line install and update of the self-hosted panel.
#
#   Install or update:  curl -fsSL https://navirack.example/install.sh | sudo bash
#   With options:       curl -fsSL https://navirack.example/install.sh | sudo bash -s -- --domain panel.example.com --admin-email me@example.com
#   Uninstall:          curl -fsSL https://navirack.example/uninstall.sh | sudo bash            (keeps the data)
#
# Run again on a server where Navirack is installed, the same command updates it ("gsm update": backup first,
# automatic rollback if the new version does not start). Every option is passed to deploy/install.sh of the
# source repository (see "--help").
#
# Environment (all optional):
#   NAVIRACK_REPO       source repository       (default: https://github.com/henoc35/gsm-server.git)
#   NAVIRACK_REF        branch or tag            (default: main)
#   NAVIRACK_SRC        local clone              (default: /opt/gsm-src)
#   NAVIRACK_CLOUD_URL, NAVIRACK_CLOUD_TOKEN  link the panel to a Navirack Cloud account (command shown in the
#                       customer area); also accepted on a server where Navirack is already installed
#   NAVIRACK_GIT_TOKEN  read-only access token, needed while the repository is private. Stored for later updates
#                       in /etc/navirack/git-credentials (root only), never in the clone's configuration.
set -eu

REPO=${NAVIRACK_REPO:-https://github.com/henoc35/gsm-server.git}
REF=${NAVIRACK_REF:-main}
SRC=${NAVIRACK_SRC:-/opt/gsm-src}
CRED_DIR=/etc/navirack
CRED=$CRED_DIR/git-credentials
GSM_HOME=${GSM_HOME:-/opt/gsm}

say()  { printf '%s\n' "$*"; }
ok()   { printf '\033[32m✓\033[0m %s\n' "$*"; }
die()  { printf '\033[31mError: %s\033[0m\n' "$*" >&2; exit 1; }

# The whole script is read before anything runs: a cut download never runs half a script.
main() {
  [ "$(id -u)" = 0 ] || die "run as root: curl -fsSL <url>/install.sh | sudo bash"
  [ "$(uname -s)" = Linux ] || die "Navirack runs on Linux (Debian or Ubuntu recommended)."

  # Piped through "curl | bash", standard input is the script itself: questions are asked on the terminal.
  if [ ! -t 0 ] && (: </dev/tty) 2>/dev/null; then exec </dev/tty; fi

  install_prerequisites
  fetch_sources

  if [ -f "$GSM_HOME/stack.env" ] && command -v gsm >/dev/null 2>&1; then
    link_cloud
    say "Navirack is already installed on this server: updating."
    exec gsm update
  fi

  if ! command -v docker >/dev/null 2>&1; then
    case " $* " in *" --install-docker "*) ;; *) set -- --install-docker "$@" ;; esac
  fi
  say "Installing Navirack from $SRC ($(git -C "$SRC" rev-parse --short HEAD))…"
  exec sh "$SRC/deploy/install.sh" "$@"
}

# Command from the Navirack Cloud customer area on a server where Navirack is already installed: the link to the
# Cloud account is written into the panel settings, then the update restarts the panel with it. A fresh install
# does the same in deploy/install.sh.
link_cloud() {
  [ -n "${NAVIRACK_CLOUD_URL:-}${NAVIRACK_CLOUD_TOKEN:-}" ] || return 0
  printf '%s' "${NAVIRACK_CLOUD_URL:-}" | grep -Eq '^https?://[A-Za-z0-9.-]+(:[0-9]+)?/?$' || die "invalid NAVIRACK_CLOUD_URL: $NAVIRACK_CLOUD_URL"
  printf '%s' "${NAVIRACK_CLOUD_TOKEN:-}" | grep -Eq '^gsmp_[0-9]+_[A-Za-z0-9_-]{20,100}$' || die "invalid NAVIRACK_CLOUD_TOKEN: copy the command shown in your Navirack Cloud area again."
  env_file="$GSM_HOME/gsm.env"
  [ -f "$env_file" ] || die "$env_file not found: is Navirack installed in $GSM_HOME?"
  sed -i '/^NAVIRACK_CLOUD_URL=/d; /^NAVIRACK_CLOUD_TOKEN=/d' "$env_file"
  printf 'NAVIRACK_CLOUD_URL=%s\nNAVIRACK_CLOUD_TOKEN=%s\n' "${NAVIRACK_CLOUD_URL%/}" "$NAVIRACK_CLOUD_TOKEN" >> "$env_file"
  chmod 600 "$env_file"
  ok "Panel linked to Navirack Cloud ($NAVIRACK_CLOUD_URL)"
}

install_prerequisites() {
  missing=
  for t in curl git; do command -v "$t" >/dev/null 2>&1 || missing="$missing $t"; done
  [ -z "$missing" ] && return 0
  say "Installing:$missing"
  if command -v apt-get >/dev/null 2>&1; then
    DEBIAN_FRONTEND=noninteractive apt-get update -q >/dev/null
    DEBIAN_FRONTEND=noninteractive apt-get install -y -q ca-certificates $missing >/dev/null
  elif command -v dnf >/dev/null 2>&1; then dnf install -y -q ca-certificates $missing >/dev/null
  elif command -v yum >/dev/null 2>&1; then yum install -y -q ca-certificates $missing >/dev/null
  elif command -v apk >/dev/null 2>&1; then apk add --no-cache ca-certificates $missing >/dev/null
  else die "install$missing by hand, then run this command again."
  fi
}

fetch_sources() {
  export GIT_TERMINAL_PROMPT=0
  helper=
  if [ -n "${NAVIRACK_GIT_TOKEN:-}" ]; then
    host=$(printf '%s' "$REPO" | sed -n 's|^https://\([^/]*\)/.*|\1|p')
    [ -n "$host" ] || die "NAVIRACK_GIT_TOKEN works with an https:// repository only."
    umask 077; mkdir -p "$CRED_DIR"
    printf 'https://x-access-token:%s@%s\n' "$NAVIRACK_GIT_TOKEN" "$host" > "$CRED"
    chmod 600 "$CRED"; umask 022
  fi
  [ -f "$CRED" ] && helper="store --file=$CRED"

  if [ -d "$SRC/.git" ]; then
    git -C "$SRC" ${helper:+-c credential.helper="$helper"} fetch -q origin "$REF" || access_error
    git -C "$SRC" checkout -q "$REF" 2>/dev/null || git -C "$SRC" checkout -q -B "$REF" FETCH_HEAD
    git -C "$SRC" merge -q --ff-only FETCH_HEAD || die "local changes in $SRC block the update: nothing was changed."
  else
    rm -rf "$SRC.new"
    git ${helper:+-c credential.helper="$helper"} clone -q --branch "$REF" "$REPO" "$SRC.new" || { rm -rf "$SRC.new"; access_error; }
    mv "$SRC.new" "$SRC"
  fi
  # "gsm update" pulls this clone later: it uses the same stored credentials.
  if [ -n "$helper" ]; then git -C "$SRC" config credential.helper "$helper"; fi
  ok "Sources: $REPO ($REF, $(git -C "$SRC" rev-parse --short HEAD))"
}

access_error() {
  die "cannot read $REPO ($REF). While the repository is private, give a read-only token:
  curl -fsSL <url>/install.sh | sudo NAVIRACK_GIT_TOKEN=<token> bash"
}

main "$@"
