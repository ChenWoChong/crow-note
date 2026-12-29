#!/bin/bash
set -euo pipefail

cd "$(dirname "$0")/.."
export DEVELOPER_DIR="${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}"
# Writing tests must run on a fresh simulator, isolated from personal notes.
target=$(xcrun simctl list runtimes available -j | node -e '
  const { runtimes } = JSON.parse(require("node:fs").readFileSync(0, "utf8"))
  const name = process.argv[1]
  const matches = d => d.name === name && name.startsWith("iPhone ")
  const runtime = runtimes
    .filter(r => r.platform === "iOS" && r.supportedDeviceTypes?.some(matches))
    .sort((a, b) => b.version.localeCompare(a.version, "en", { numeric: true }))[0]
  if (!runtime) throw Error("请在 Xcode 中安装支持 " + name + " 的 iOS 模拟器运行时")
  console.log(runtime.supportedDeviceTypes.find(matches).identifier, runtime.identifier)
' -- "${1:-iPhone 16 Pro}")
read -r model runtime <<< "$target"
device=$(xcrun simctl create "Crow Note QA $$" "$model" "$runtime")
cleanup() {
  xcrun simctl shutdown "$device" >/dev/null 2>&1 || true
  xcrun simctl delete "$device"
}
trap cleanup EXIT
xcrun simctl bootstatus "$device" -b
mkdir -p ios/build
result="$PWD/ios/build/Acceptance-$(date +%Y%m%d-%H%M%S).xcresult"
echo "测试结果与截图保存在 $result"
# Keep the signed runner in Xcode's DerivedData. A simulator installing
# directly from a protected Documents checkout can stall copying the app.
xcodebuild -project ios/CrowNote.xcodeproj -scheme CrowNote -configuration Debug \
  -destination "platform=iOS Simulator,id=$device" COPY_PHASE_STRIP=NO \
  -resultBundlePath "$result" -parallel-testing-enabled NO \
  -test-timeouts-enabled YES -default-test-execution-time-allowance 90 test
