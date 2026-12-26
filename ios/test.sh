#!/bin/bash
set -euo pipefail

cd "$(dirname "$0")/.."
export DEVELOPER_DIR="${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}"
# These tests edit, archive and trash files. Never install them on the user's simulator.
runtime=$(xcrun simctl list runtimes available -j | node -e '
  const { runtimes } = JSON.parse(require("node:fs").readFileSync(0, "utf8"))
  const runtime = runtimes
    .filter(r => r.platform === "iOS" && r.supportedDeviceTypes?.some(d => d.name === "iPhone 16 Pro"))
    .sort((a, b) => b.version.localeCompare(a.version, "en", { numeric: true }))[0]
  if (!runtime) throw Error("请在 Xcode 中安装支持 iPhone 16 Pro 的 iOS 模拟器运行时")
  console.log(runtime.identifier)
')
device=$(xcrun simctl create "Crow Note QA $$" com.apple.CoreSimulator.SimDeviceType.iPhone-16-Pro "$runtime")
cleanup() {
  xcrun simctl shutdown "$device" >/dev/null 2>&1 || true
  xcrun simctl delete "$device"
}
trap cleanup EXIT
xcrun simctl bootstatus "$device" -b
mkdir -p ios/build
result="$PWD/ios/build/Acceptance-$(date +%Y%m%d-%H%M%S).xcresult"
echo "测试结果与截图保存在 $result"
xcodebuild -project ios/CrowNote.xcodeproj -scheme CrowNote -configuration Debug \
  -destination "platform=iOS Simulator,id=$device" -derivedDataPath "$PWD/ios/build" \
  -resultBundlePath "$result" -parallel-testing-enabled NO \
  -test-timeouts-enabled YES -default-test-execution-time-allowance 90 test
