#!/usr/bin/env bash
# sherpa-onnx's prebuilt libraries, which the sherpa-onnx-sys crate's build script would otherwise
# download from GitHub with no checksum (#420): each archive downloaded here once, into
# packages/dictation/sherpa-onnx/, and kept only when it matches the SHA-256 pinned below. The
# repository's .cargo/config.toml points SHERPA_ONNX_ARCHIVE_DIR at that folder, so the crate takes its
# archive from here and fails if it's missing, rather than downloading one.
# Usage: fetch-sherpa-onnx.sh [target…]   (linux-x64, darwin-arm64, darwin-x64, win32-x64, android;
#                                          by default this machine's)
set -euo pipefail
cd "$(dirname "$0")"

# The crate's version, which names the archives: Cargo.toml pins sherpa-onnx to it exactly. To bump:
# the version here and in Cargo.toml, and each archive's SHA-256 from GitHub's digest of the release
# asset (gh api repos/k2-fsa/sherpa-onnx/releases/tags/v<version> --jq '.assets[] | .name+" "+.digest').
version=2.0.0
grep -q "^sherpa-onnx = { version = \"=$version\"" Cargo.toml || {
  echo "Cargo.toml doesn't pin sherpa-onnx $version: bump the version and checksums here with it." >&2
  exit 1
}

# What the desktop app links in (static) on each platform, and the Android app's shared libraries.
archive() {
  case "$1" in
    linux-x64) echo "sherpa-onnx-v$version-linux-x64-static-lib.tar.bz2 d9879a4b8b6abc6ad4168887d7428776c2eb04646b19b744e1307a597555bc17" ;;
    darwin-arm64) echo "sherpa-onnx-v$version-osx-arm64-static-lib.tar.bz2 5e5bdce1d7fc834857278d8bb26f878de6a55c7085e589ed1e41a00baca643ec" ;;
    darwin-x64) echo "sherpa-onnx-v$version-osx-x64-static-lib.tar.bz2 a6096bb89cb92e071f5fca4a9a869f7251587b707dd52852adc1a8ad6ace9051" ;;
    win32-x64) echo "sherpa-onnx-v$version-win-x64-static-MT-Release-lib.tar.bz2 13cbef1926eea3bc01c8eb59bbfa3806f02f904a76664c215c4e20989866704a" ;;
    android) echo "sherpa-onnx-v$version-android.tar.bz2 578650d0221255566bd7c88bd3a0deeb974b8562a332a6a875b35bd00b7e0f5d" ;;
    *) echo "No sherpa-onnx archive for \"$1\": one of linux-x64, darwin-arm64, darwin-x64, win32-x64, android." >&2; return 1 ;;
  esac
}

sha256() {
  if command -v sha256sum > /dev/null; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d ' ' -f 1
}

host() {
  case "$(uname -s)-$(uname -m)" in
    Linux-x86_64) echo linux-x64 ;;
    Darwin-arm64) echo darwin-arm64 ;;
    Darwin-x86_64) echo darwin-x64 ;;
    MINGW*-x86_64 | MSYS*-x86_64 | CYGWIN*-x86_64) echo win32-x64 ;;
    *) echo "No sherpa-onnx archive for this machine ($(uname -s) $(uname -m))." >&2; return 1 ;;
  esac
}

dir=sherpa-onnx
mkdir -p "$dir"
targets=("$@")
[[ ${#targets[@]} -gt 0 ]] || targets=("$(host)")
for target in "${targets[@]}"; do
  spec=$(archive "$target")
  read -r name expected <<< "$spec"
  out="$dir/$name"
  [[ -f "$out" && "$(sha256 "$out")" == "$expected" ]] && continue
  echo "Downloading $name" >&2
  # Retried on any failure, and kept only when whole and matching: a part or a changed file would
  # otherwise be taken for the archive next time.
  curl -sSfL --retry 5 --retry-all-errors --retry-delay 10 -o "$out.part" \
    "https://github.com/k2-fsa/sherpa-onnx/releases/download/v$version/$name"
  actual=$(sha256 "$out.part")
  if [[ "$actual" != "$expected" ]]; then
    rm -f "$out.part" "$out"
    echo "$name doesn't match its checksum (expected $expected, got $actual): not used." >&2
    exit 1
  fi
  mv "$out.part" "$out"
done
