#!/bin/bash
set -euo pipefail

cd "$(dirname "$0")/.."
export DEVELOPER_DIR="${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}"
# Prefer iPhone 16 Pro if installed, otherwise use the newest available Pro.
device=${IOS_SIMULATOR_ID:-$(xcrun simctl list devices available -j | node -e '
  const { devices } = JSON.parse(require("node:fs").readFileSync(0, "utf8"))
  const phones = Object.values(devices).flat()
    .filter(d => d.name.startsWith("iPhone "))
    .sort((a, b) => b.name.localeCompare(a.name, "en", { numeric: true }))
  const phone = phones.find(d => d.name === "iPhone 16 Pro")
    ?? phones.find(d => /\d+ Pro$/.test(d.name)) ?? phones[0]
  if (!phone) throw Error("请在 Xcode 中安装 iOS 模拟器")
  console.log(phone.udid)
')}
derived="$PWD/ios/build"
app="$derived/Build/Products/Debug-iphonesimulator/CrowNote.app"

xcodebuild -project ios/CrowNote.xcodeproj -scheme CrowNote -configuration Debug \
  -destination "platform=iOS Simulator,id=$device" -derivedDataPath "$derived" build
if [[ "${1:-run}" = build ]]; then exit 0; fi

xcrun simctl bootstatus "$device" -b
if [[ -d "$DEVELOPER_DIR/Applications/Simulator.app" ]]; then
  open -a "$DEVELOPER_DIR/Applications/Simulator.app" --args -CurrentDeviceUDID "$device"
elif [[ -d "$DEVELOPER_DIR/../Applications/DeviceHub.app" ]]; then
  open -a "$DEVELOPER_DIR/../Applications/DeviceHub.app"
fi
xcrun simctl install "$device" "$app"
xcrun simctl launch --terminate-running-process "$device" com.wochong.crownote
