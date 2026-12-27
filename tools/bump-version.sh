#!/bin/sh
# 公開前に実行する: CSS / JS の参照に付けたバージョン (?v=N) を1つ上げる。
# GitHub Pages はファイルを10分キャッシュするため、番号を変えないと
# 更新直後に新旧のファイルが混ざって読み込まれることがある。
set -e
cd "$(dirname "$0")/.."
cur=$(sed -n 's/.*js\/main\.js?v=\([0-9][0-9]*\).*/\1/p' index.html | head -1)
next=$((cur + 1))
sed -i '' -E "s/(\.(css|js))\?v=[0-9]+/\1?v=${next}/g" index.html js/main.js js/brain.js js/seeds.js
echo "v${cur} -> v${next}"
grep -n "?v=" index.html js/*.js
