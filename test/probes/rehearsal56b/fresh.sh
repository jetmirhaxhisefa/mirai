#!/bin/sh
# fresh.sh: a new probe home for one rehearsal (prep.mjs); prints its path. clean.sh <work> removes one.
cd "$(dirname "$0")" && node prep.mjs 2>/dev/null | grep "^/.*mirai-probes-r56b-" | tail -1
