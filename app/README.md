# Pilupu, the Android app

Name ringtones for Telugu names. Android 8 to 16. Package `com.pilupu.app`. Version 0.2 (build 3) is in Google Play's closed test; this is 0.3.1 (build 5), which gets its names and songs from the CMS.

| Folder | What it holds |
| --- | --- |
| `www/` | The screens: `index.html`, `app.css`, `app.js`, `names.json` (1,500 names, used until the first list from the CMS arrives) |
| `songs/` | Songs inside the app, so that popular names play before the first list from the CMS arrives: `0001a.mp3` and `0001b.mp3` are versions A and B of name 1. Not in git; without them the app waits for the CMS |
| `app/src/main/java` | The phone side: the names list and song downloads (`Songs.kt`), player, setting the ringtone, notifications, sharing |

## Build

You need JDK 17 or newer, the Android SDK, Gradle 8.13 or newer and Node.js.

1. Make `local.properties` with `sdk.dir=` and the path of the Android SDK.
2. For a build that Google Play or earlier installs accept, put the key back in `signing/`: `pilupu.jks`, and `signing.properties` with `password=`. The key is not in git. Without it, the build is signed with a test key.
3. Raise `versionCode` in `app/build.gradle.kts`, and run `./build.sh` for an APK. For Play, run `gradle bundleRelease` after it.

## Where the songs come from

The CMS publishes `catalog/latest.json` to the S3 bucket, and the app reads it when it opens (at most every 10 minutes). The list stays on the phone, a song is downloaded the first time it is played, set or shared, and the 60 songs used last are kept. The bucket's address is `songs` in `app/build.gradle.kts`; `gradle -Psongs=http://10.0.2.2:9000 assembleDebug` uses a test server.

Names asked for are still sent by email. Before this version goes to Google Play, the privacy policy page, the Data safety form and the age rating in Play Console must say that the app uses the internet.
