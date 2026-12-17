#!/bin/zsh
cd -- "${0:A:h}" || exit 1
if ! command -v node > /dev/null; then
  nodes=("$HOME"/.nvm/versions/node/*/bin/node(Nom))
  if (( ! ${#nodes} )); then
    echo '未找到 Node.js，请双击 index.html 使用离线版。'
    exit 1
  fi
  export PATH="${nodes[1]:h}:$PATH"
fi
exec node ./coach.cjs
