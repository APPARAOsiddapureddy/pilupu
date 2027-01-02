#!/bin/bash
# Copies the pages and songs into the app, then builds the signed APK.  ./build.sh [Release|Debug]
set -e; cd "$(dirname "$0")"; A=app/src/main/assets; rm -rf $A; mkdir -p $A/www
cp -r www/index.html www/names.json www/fonts $A/www/
# songs/0001a.mp3, songs/0001b.mp3 ...: songs inside the app, for the time before the first list from the CMS arrives. They are not in git.
mkdir -p songs $A/songs; (cd songs; ls | grep -E '^[0-9]{4}[ab]\.mp3$' | sed 's/\.mp3$//' | sort | awk 'BEGIN{printf "["}{printf "%s\"%s\"",(NR>1?",":""),$0}END{print "]"}') > $A/www/songs.json; cp songs/[0-9]*.mp3 $A/songs/ 2>/dev/null || true
if command -v npx >/dev/null; then npx --yes esbuild www/app.js --target=chrome74 --outfile=$A/www/app.js --log-level=warning; npx --yes esbuild www/app.css --target=chrome74 --outfile=$A/www/app.css --log-level=warning; else cp www/app.js www/app.css $A/www/; fi
gradle ${SONGS:+-Psongs=$SONGS} --no-daemon --console=plain -q assemble${1:-Release}; find app/build/outputs/apk -name "*.apk" -exec ls -la {} \;
