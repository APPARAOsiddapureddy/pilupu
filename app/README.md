# Pilupu, the Android app

Name ringtones for Telugu names. Android 8 to 16. Package `com.pilupu.app`. Version 0.2 (build 3) is in Google Play's closed test.

| Folder | What it holds |
| --- | --- |
| `www/` | The screens: `index.html`, `app.css`, `app.js`, `names.json` (1,500 names), `songs.json` (numbers whose real songs are in the build) |
| `songs/` | `beat-*.mp3`, test music until the real songs come from S3. A real song goes in as `0001a.mp3` and `0001b.mp3` (the name's number, version A and B), and its number goes in `songs.json` |
| `app/src/main/java` | The phone side: player, setting the ringtone, notifications, sharing |

## Build

You need JDK 17 or newer, the Android SDK, Gradle 8.13 or newer and Node.js.

1. Make `local.properties` with `sdk.dir=` and the path of the Android SDK.
2. For a build that Google Play or earlier installs accept, put the key back in `signing/`: `pilupu.jks`, and `signing.properties` with `password=`. The key is not in git. Without it, the build is signed with a test key.
3. Raise `versionCode` in `app/build.gradle.kts`, and run `./build.sh` for an APK. For Play, run `gradle bundleRelease` after it.

This version does not use the internet. Names asked for are sent by email. When songs start to come from S3, the privacy policy, the Data safety form and the age rating in Play Console must change too.
