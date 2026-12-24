# Only to try the launcher's Linux path from a Mac: a Linux "host" with node, git and the Docker client,
# running MIRAI's launcher (never an agent) against the same Docker. Not part of the design.
FROM docker:29-cli
RUN apk add --no-cache nodejs git python3 ripgrep bash
