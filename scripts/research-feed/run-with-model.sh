#!/usr/bin/env bash
# Ephemeral, loopback-only model server. No API key or paid endpoint.
set -eu
cache_dir="${REOPSY_MODEL_DIR:-${RUNNER_TEMP:-/tmp}/reopsy-abstract-model}"
mkdir -p "$cache_dir"
prepare() (
  set -e
  cd "$cache_dir"
  fetch_artifact() {
    local url="$1" expected="$2" file="$3" bytes="$4"
    if test -f "$file" && printf '%s  %s\n' "$expected" "$file" | sha256sum --status -c -; then return; fi
    rm -f -- "$file.tmp"
    curl -qfsSL --proto '=https' --proto-redir '=https' --max-time 110 --connect-timeout 15 \
      --max-filesize "$bytes" --retry 1 --retry-max-time 135 "$url" -o "$file.tmp" || return
    printf '%s  %s\n' "$expected" "$file.tmp" | sha256sum --status -c - || return
    mv "$file.tmp" "$file"
  }
  fetch_artifact 'https://github.com/ggml-org/llama.cpp/releases/download/b6300/llama-b6300-bin-ubuntu-x64.zip' \
      'e5ef7539172b1c2e663e07ad071be0be4a9df8ed5f240a8a715924bca301ac3e' llama.zip 13513372 || exit 1
  fetch_artifact 'https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/9217f5db79a29953eb74d5343926648285ec7e67/qwen2.5-0.5b-instruct-q4_k_m.gguf?download=true' \
      '74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db' model.gguf 491400032 || exit 1
  # Always extract from the verified archive, not an executable from cache.
  rm -rf -- model-runtime
  unzip -oq llama.zip -d model-runtime || exit 1
)
server=
cleanup() {
  if test -n "$server"; then kill "$server" 2>/dev/null || true; wait "$server" 2>/dev/null || true; fi
  rm -rf -- "$cache_dir/model-runtime" 
}
trap cleanup EXIT
unset REOPSY_LOCAL_MODEL
if prepare; then
  bin="$cache_dir/model-runtime/build/bin"
  LD_LIBRARY_PATH="$bin" "$bin/llama-server" --host 127.0.0.1 --port 18761 \
    --alias reopsy-cpu --model "$cache_dir/model.gguf" --threads 3 --ctx-size 4096 --parallel 1 \
    --no-webui >/dev/null 2>&1 &
  server=$!
  for _ in $(seq 1 45); do
    if ! kill -0 "$server" 2>/dev/null; then break; fi
    if curl -qfsS --noproxy '*' --max-time 1 http://127.0.0.1:18761/health >/dev/null 2>&1; then
      export REOPSY_LOCAL_MODEL=1
      break
    fi
    sleep 1
  done
fi
if test "${REOPSY_LOCAL_MODEL:-}" = 1; then
  echo 'Abstract model: pinned local CPU API available.'
else
  echo 'Abstract model unavailable; using bounded source highlights or metadata.'
fi
"$@"
