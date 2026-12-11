#!/bin/zsh
# mir.sh <work> <mirai args…>: `mirai …` in the probe repo, not a terminal (stdin closed), with the
# probe's env only. Output goes to stdout and <work>/log/mir.log.
W=$1; shift
S=${0:A:h}
cd $W/repo
env -i $(node -e "const e=require('$W/env.json');for(const[k,v]of Object.entries(e))console.log(k+'='+v)") $W/bin/node $S/mi.mjs "$@" </dev/null 2>&1 | tee -a $W/log/mir.log
