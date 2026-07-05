#!/bin/bash
cd /home/user/项目/centaur-image-studio

# 如果后端没在跑，先启动
if ! ss -tlnp 2>/dev/null | grep -q ':8619 '; then
    python3 backend/server.py &
    sleep 1
fi

# 启动 Electron
npx electron . --no-sandbox 2>/dev/null
