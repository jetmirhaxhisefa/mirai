#!/bin/sh
# clean.sh <work>: removes a 56b probe home (its trust trees are read-only, so made writable first).
case "$1" in "$HOME"/.mirai-probes-r56b-*) chmod -R u+w "$1" && rm -rf "$1";; *) echo "not a 56b probe home: $1"; exit 2;; esac
