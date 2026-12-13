#!/bin/sh
# The game is served by nginx; the rooms run beside it and are restarted if they ever stop.
(while true; do node /srv/server/index.mjs; sleep 1; done) &
exec nginx -g 'daemon off;'
