#!/bin/zsh
# node.sh <work> <script> <args…>: a rehearsal script with the probe's env only.
W=$1; S=${0:A:h}; script=$2; shift 2
cd $W
env -i $(node -e "const e=require('$W/env.json');for(const[k,v]of Object.entries(e))console.log(k+'='+v)") $W/bin/node $S/$script $W "$@" 2>&1 | tee -a $W/log/scripts.log
