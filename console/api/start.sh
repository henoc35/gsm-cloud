#!/bin/sh
# Container start: the schema is migrated (idempotent, version kept in console_meta), the first owner is created
# when CONSOLE_OWNER_EMAIL is set (nothing happens if the account exists), then the server takes over.
set -eu
if [ -n "${CONSOLE_OWNER_EMAIL:-}" ]; then node dist/seed.js; fi
exec node dist/server.js
