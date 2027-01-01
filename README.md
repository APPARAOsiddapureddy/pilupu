# Pilupu (పిలుపు)

Telugu name ringtones: search your name, listen, set it as your ringtone.

| Folder | What it is | Where it runs |
| --- | --- | --- |
| [`app/`](app/README.md) | The Android app | Google Play, closed test |
| [`cms/`](cms/README.md) | Names, songs, requests and app settings | Vercel, project root `cms` |
| [`store/`](store/listing.md) | Play Store text, pictures and privacy policy | Play Console |

```
CMS on Vercel --songs and the list--> S3 <--reads-- app        (next step: today the app plays test music)
```

Not in this repository, and never to be added: the app's signing key, `.env` files and the song files.
