# The spike's agent image: Claude Code pinned to a version, the base image pinned by digest. The same
# file builds on macOS (arm64) and Linux (amd64 or arm64). No token, no project file, no key in it.
FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202
ARG CLAUDE_VERSION=2.1.353
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates git ripgrep procps curl python3 \
 && rm -rf /var/lib/apt/lists/* \
 && npm install -g --no-fund --no-audit "@anthropic-ai/claude-code@${CLAUDE_VERSION}" \
 && rm -rf /root/.npm /tmp/* \
 && claude --version | grep -qF "${CLAUDE_VERSION} "
COPY inside.mjs /opt/mirai/inside.mjs
# Linux doesn't let other processes of the same user look into the memory of a program they may run but
# not read. The login token is in Claude Code's memory and passes through node's: with this, the agent's
# Bash can't take it from there. The build stops here if Claude Code can't start that way, and the
# `token-memory` check says whether it holds.
ARG HIDE_MEMORY=1
RUN if [ "$HIDE_MEMORY" = 1 ]; then chmod 711 "$(readlink -f /usr/local/bin/claude)" /usr/local/bin/node; fi
ENV DISABLE_AUTOUPDATER=1 CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1
LABEL mirai.claude=${CLAUDE_VERSION}
USER 1000:1000
RUN HOME=/tmp/h claude --version && node -e 0
# --disable-sigusr1: a signal from Bash would otherwise open node's debugger, which reads the memory.
ENTRYPOINT ["/usr/local/bin/node", "--disable-sigusr1", "/opt/mirai/inside.mjs"]
