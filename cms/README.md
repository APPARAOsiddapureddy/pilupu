# Pilupu CMS

Names, songs, requests and app settings for Pilupu. It starts with 1,500 names and 3,000 songs already filled in: lyrics, singer, style, source link and expected file name. Only the song files are missing.

```
CMS page  --uploads songs straight to-->  S3  <--reads list and songs--  Pilupu app
   |                                                                        |
   +------------------ Publish writes the list         asks for a name -----+
```

The app never reads the CMS database. It reads one list file and the songs from S3, so it keeps working when the CMS is off.

## Run it on Vercel

1. In Vercel, **Add New > Project**, import this repository, and set **Root Directory** to `cms`. Everything else comes from `vercel.json`.
2. Under **Environment Variables**, add `ADMIN_EMAIL` and `ADMIN_PASSWORD` (10 or more characters). They make the first owner; after that, people are added on the Team page.
3. Open **Storage**, create a **Neon** Postgres database in **Singapore** and connect it to the project. Vercel adds `DATABASE_URL` by itself.
4. Deploy. The first sign-in fills the database with the 1,500 names.

`vercel.json` runs the CMS in Singapore (`sin1`), next to the database. If the database is somewhere else, change the region there. Every push to `main` deploys again.

## Connect S3

Songs need S3. Without it, names, requests and settings already work.

1. Open AWS CloudShell, paste `aws/setup.sh` and run it. It makes a private-by-default bucket in Mumbai, lets phones read only `songs/` and `catalog/`, allows uploads from `*.vercel.app` and http://localhost:8080, makes a key that can only use this bucket, tests all of it, and prints one line that starts with `PILUPU1-`.
2. Add that line in Vercel as `S3_CODE` and deploy again. It works like a password. For a bucket made by hand, add `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY` instead. Do not use the `AWS_...` names on Vercel: Neon fills those with keys for its own storage.
3. In the CMS, **Storage > Test the connection**. Every line must be green.
4. **Upload:** drop the whole `Name Ringtones` folder (3,000 files, 2.8 GB). If it stops, drop it again; finished songs are skipped. The page removes the hidden tags inside each file, which contain the Suno project code.
5. **Publish to app.** The address under **Storage > What the app reads** is what the app needs.

With a domain of your own, add `https://` + that domain to the bucket's CORS rule. A CloudFront address in front of the bucket makes songs start faster and cost less: put it in `PUBLIC_FILES_URL`, deploy and publish again.

An AWS account on the Free plan closes after 6 months or when its credits run out, and the songs go with it. Move it to the Paid plan before the public launch.

## Run it on a Mac

Double-click `Start Pilupu CMS.command`, or run `npm install` and `npm start` with a `.env` file. It opens at http://localhost:8080 and keeps its records in `data/`, apart from the ones on Vercel, unless `DATABASE_URL` is set.

## Before many phones ask for names

Every question to `/v1/requests` wakes the database, and a free database has a limited number of hours each month. Let the app ask only when it opens, and move to a paid database when it has many users.

## Files in S3

| Path | What | Who can read |
| --- | --- | --- |
| `songs/S00001/play-1-xxxx.mp3` | A song. A new upload gets a new address, so phones can keep files forever | Everyone |
| `catalog/latest.json` | Points to the newest list; phones look at it at most once a minute | Everyone |
| `catalog/<version>.json` | The list: names, spellings, songs, app settings, notification texts | Everyone |
| `backups/latest.json.gz`, `backups/<date>.json.gz` | The whole CMS, saved at every publish (on a computer also every 10 minutes). An empty database fills itself from it | CMS only |

## For the app

1. `GET <files>/catalog/latest.json` gives `{ version, url, names, songs, min_version }`. Load `url` only when `version` changed.
2. A song's address is `files_url + "/" + files.play.key`. Skip songs outside `from` and `until`, and any `use` or `access` the app does not know.
3. Ask for a name: `POST /v1/requests` with `{ "name", "script", "gender", "use", "lang", "user", "app" }`. `user` is a random ID made on the phone, never an email. The answer is `{ "ready": true, "name_id" }` or `{ "id", "status", "due_at" }`.
4. Look at requests: `GET /v1/requests?ids=R1,R2`. When `status` is `ready`, show the notification.

New fields may appear in the list at any time; the app must ignore the ones it does not know. `format` changes only if an old app could not read the list.

## For automatic runs

Send `Authorization: Bearer <API_TOKEN>`. `GET /api/requests` lists waiting names, `POST /api/requests/:id/start` makes the name with two empty versions, `POST /api/upload` then `PUT` then `POST /api/uploaded` adds a song, `POST /api/publish` sends it to phones.

## Code

| File | What |
| --- | --- |
| `web/schema.js` | Every field, in one place |
| `web/core.js` | All rules: names, songs, requests, publishing |
| `web/app.js`, `style.css` | The screens |
| `aws/setup.sh` | The S3 setup |
| `lib/` | The request handler, S3, sign-in, records in Postgres or SQLite, backups |
| `api/index.js`, `vercel.json` | Start on Vercel |
| `server.js`, `setup.js` | Start on a computer |
| `test/` | `npm test` |
