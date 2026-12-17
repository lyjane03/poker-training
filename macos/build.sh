#!/bin/bash
# 原网页仍可直接双击。这里只构建独立 Mac 应用，不覆盖已有安装。
set -eu
cd "$(dirname "$0")/.."
dest="${1:-$HOME/Applications}"
mkdir -p "$dest"
dest=$(cd "$dest" && pwd)
id=local.poker.trainer.v2
name=德扑训练室
source=macos/main.m
if [ "${2:-}" = --test ]; then
  id="$id.test.$(uuidgen)"
  name=德扑训练室测试
  source=test/mac-window.m
fi
target="$dest/$name.app"
if [ -e "$target" ]; then echo "已存在 $target，请选择空的输出目录。" >&2; exit 1; fi
scratch=$(mktemp -d "$dest/.trainer-build.XXXXXXXX")
trap 'rm -rf "$scratch"' EXIT
app="$scratch/$name.app"
contents="$app/Contents"
assets="$contents/Resources"
mkdir -p "$contents/MacOS" "$assets/trainer" "$scratch/AppIcon.iconset"
cp -R index.html css js coach.cjs "$assets/trainer/"
# 原生页面不需要任何外部网页或网络脚本，教练消息经 WebKit 传递。
sed -i '' "/<meta charset=/a\\
  <meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; script-src 'self' file:; style-src 'self' file: 'unsafe-inline'; img-src 'self' file: data:; base-uri 'none'; form-action 'none'\">
" "$assets/trainer/index.html"
cat > "$contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>$id</string>
<key>CFBundleName</key><string>$name</string>
<key>CFBundleDisplayName</key><string>$name</string>
<key>CFBundleExecutable</key><string>Trainer</string>
<key>CFBundleIconFile</key><string>AppIcon</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleVersion</key><string>1</string>
<key>CFBundleShortVersionString</key><string>2.0</string>
<key>CFBundleDevelopmentRegion</key><string>zh_CN</string>
<key>NSHighResolutionCapable</key><true/>
<key>LSMinimumSystemVersion</key><string>13.0</string>
<key>NSPrincipalClass</key><string>NSApplication</string>
</dict></plist>
PLIST
flags=(-O2 -fobjc-arc -fmodules -mmacosx-version-min=13.0 -framework Cocoa)
xcrun clang "${flags[@]}" macos/icon.m -o "$scratch/icon"
"$scratch/icon" "$scratch/AppIcon.iconset"
iconutil -c icns -o "$assets/AppIcon.icns" "$scratch/AppIcon.iconset"
xcrun clang "${flags[@]}" -framework WebKit "$source" -o "$contents/MacOS/Trainer"
plutil -lint "$contents/Info.plist"
codesign --force --sign - --identifier "$id" "$app"
codesign --verify --strict "$app"
mv "$app" "$target"
echo "$target"
