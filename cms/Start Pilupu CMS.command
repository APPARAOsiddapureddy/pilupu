#!/bin/bash
# Double-click to start the CMS on a Mac. Keep this window open while you use it.
cd "$(dirname "$0")" || exit 1
finish() { echo; echo "$1"; echo "You can close this window."; read -r _; exit 1; }
if curl -s -m 2 http://localhost:8080/health | grep -q '"ok"'; then echo "The CMS is already running."; open http://localhost:8080; exit 0; fi

good() { [ -x "$1" ] && "$1" -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)' 2>/dev/null; }
NODE=""
for n in "$PWD/.node/bin/node" "$(command -v node)" /opt/homebrew/bin/node /usr/local/bin/node "$HOME"/.nvm/versions/node/*/bin/node; do if good "$n"; then NODE="$n"; break; fi; done
if [ -z "$NODE" ]; then
  echo "Getting Node.js from nodejs.org (only the first time)..."
  case "$(uname -m)" in arm64) A=arm64 ;; *) A=x64 ;; esac
  W=https://nodejs.org/dist/latest-v22.x; S=$(curl -fsSL "$W/SHASUMS256.txt") || finish "nodejs.org cannot be reached. Check the internet and try again."
  L=$(echo "$S" | grep "darwin-$A.tar.gz\$"); F=${L##* }; H=${L%% *}
  curl -fL --progress-bar -o .node.tgz "$W/$F" || finish "The download stopped. Try again."
  [ "$(shasum -a 256 .node.tgz | cut -d' ' -f1)" = "$H" ] || { rm -f .node.tgz; finish "The download was damaged. Try again."; }
  rm -rf .node; mkdir .node; tar -xzf .node.tgz -C .node --strip-components 1; rm -f .node.tgz; NODE="$PWD/.node/bin/node"; good "$NODE" || finish "Node.js could not start on this Mac."
fi
export PATH="$(dirname "$NODE"):$PATH"

if [ ! -d node_modules/@aws-sdk/client-s3 ]; then echo "Preparing the CMS (only the first time)..."; npm ci --omit=dev --silent --no-fund --no-audit || finish "Preparing failed. Check the internet and try again."; fi
if [ ! -f .env ]; then "$NODE" setup.js || finish "The setup was not finished. Double-click again to start over."; fi
( for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do sleep 1; if curl -s -m 1 http://localhost:8080/health | grep -q '"ok"'; then open http://localhost:8080; break; fi; done ) &
echo; echo "Pilupu CMS is starting at http://localhost:8080"; echo "Keep this window open. Closing it stops the CMS; the app keeps working."; echo
WAKE=""; command -v caffeinate >/dev/null && WAKE="caffeinate -is"
$WAKE "$NODE" --no-warnings --env-file=.env server.js || finish "The CMS stopped."
