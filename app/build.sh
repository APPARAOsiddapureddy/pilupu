#!/bin/bash
# Copies the pages and songs into the app, then builds the signed APK.  ./build.sh [Release|Debug]
set -e; cd "$(dirname "$0")"; A=app/src/main/assets; rm -rf $A; mkdir -p $A/www
cp -r www/index.html www/names.json www/songs.json www/fonts $A/www/; cp -r songs $A/songs
if command -v npx >/dev/null; then npx --yes esbuild www/app.js --target=chrome74 --outfile=$A/www/app.js --log-level=warning; npx --yes esbuild www/app.css --target=chrome74 --outfile=$A/www/app.css --log-level=warning; else cp www/app.js www/app.css $A/www/; fi
gradle --no-daemon --console=plain -q assemble${1:-Release}; find app/build/outputs/apk -name "*.apk" -exec ls -la {} \;
