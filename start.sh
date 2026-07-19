#!/bin/bash
cd /home/user/项目/centaur-image-studio || exit 1

state_dir="${XDG_STATE_HOME:-/home/user/.local/state}/centaur-image-studio"
mkdir -p "$state_dir"

# 启动 Electron
exec npx electron . --no-sandbox >>"$state_dir/workbench.log" 2>&1
