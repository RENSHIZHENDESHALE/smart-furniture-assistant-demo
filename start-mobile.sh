#!/usr/bin/env bash
set -euo pipefail

PORT="${1:-4173}"
IP="$(ipconfig getifaddr en0 2>/dev/null || true)"

if [[ -z "$IP" ]]; then
  IP="$(ifconfig | awk '/inet / && $2 !~ /^127\\./ { print $2; exit }')"
fi

if [[ -z "$IP" ]]; then
  echo "没有找到局域网 IP。请确认 Mac 已连接 Wi-Fi。"
  exit 1
fi

echo "手机和这台 Mac 连接同一个 Wi-Fi 后，打开："
echo "http://$IP:$PORT"
echo
echo "如果浏览器提示无法访问，请检查 macOS 防火墙是否允许 Node.js 接入局域网。"
echo "事实新闻接口："
echo "http://$IP:$PORT/api/news"

HOST=0.0.0.0 PORT="$PORT" node server.js
