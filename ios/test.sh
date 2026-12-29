#!/bin/sh
set -eu
cd "$(dirname "$0")"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
(cd ../cashloop && FIXTURES="$work" go test -run '^TestBrowserFixtures$')
swiftc Shared/Connection.swift Share/Attachment.swift Tests/ImportChecks.swift -o "$work/checks"
"$work/checks" "$work"

if xcrun --find xcodebuild >/dev/null 2>&1 && xcrun --sdk iphonesimulator --show-sdk-path >/dev/null 2>&1; then
    xcodebuild -project Cashloop.xcodeproj -scheme Cashloop -configuration Debug -destination 'generic/platform=iOS Simulator' \
        -derivedDataPath "$work/build" CODE_SIGNING_ALLOWED=NO build
    test -d "$work/build/Build/Products/Debug-iphonesimulator/Cashloop.app/PlugIns/Share.appex"
    test -s "$work/build/Build/Products/Debug-iphonesimulator/Cashloop.app/Phone.css"
else
    echo "Kein iOS-SDK. Prüfe beide Targets mit Mac Catalyst."
    sdk=$(xcrun --show-sdk-path)
    support="$sdk/System/iOSSupport"
    set -- -typecheck -target "$(uname -m)-apple-ios17.0-macabi" -sdk "$sdk" \
        -Fsystem "$support/System/Library/Frameworks" -Xcc -isystem -Xcc "$support/usr/include" -I "$support/usr/lib/swift"
    swiftc "$@" Shared/*.swift Cashloop/*.swift
    swiftc "$@" -application-extension Shared/*.swift Share/*.swift
fi
