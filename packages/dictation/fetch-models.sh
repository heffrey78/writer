#!/usr/bin/env bash
# The speech model for the tests, into models/ (not committed): each source downloaded once into
# models/downloads/, then installed by the crate's own `install`, as a host would.
set -euo pipefail
cd "$(dirname "$0")"
# The crate builds against sherpa-onnx's prebuilt libraries, checked here first.
./fetch-sherpa-onnx.sh
dir="${1:-models}"
# Already whole (CI's cache): nothing to fetch.
cargo run -q --release --example install -- "$dir" 2> /dev/null && exit 0
mkdir -p "$dir/downloads"
urls=$(sed -n 's/^ *url: "\(https[^"]*\)",$/\1/p' src/model.rs)
files=()
for url in $urls; do
  out="$dir/downloads/$(basename "$url")"
  # Retried on any failure (a host refusing or dropping it now and then), and kept only when whole:
  # a part left by a failed run would be taken for the download next time.
  [[ -s "$out" ]] || { curl -sSfL --retry 5 --retry-all-errors --retry-delay 10 -o "$out.part" "$url" && mv "$out.part" "$out"; }
  files+=("$out")
done
cargo run -q --release --example install -- "$dir" "${files[@]}"
