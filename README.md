# Jadav Maths

The student page in index.html reads published lesson data from the Cloudflare lessons API. The static build copies only index.html and the teaching PDFs and presentations at the repository root. Keep the server sources out of the public asset directory.

## Daily updates
Use the Cloudflare Access protected dashboard to edit lessons and HTTPS links. Select the grade and unit, edit the lesson, choose visibility and optionally set Last Lesson. Save and wait for confirmation before refreshing the student page.

## Backend
The lessons directory contains the Worker, protected dashboard source, migrations and disposable SQLite tests. Use Node 24 and install dependencies with the lockfile. Run node test.mjs inside lessons. For maintenance copy wrangler.example.toml to an ignored wrangler.toml and supply the environment-specific database ID, STUDENT origin, ISSUER and Access AUD settings. Store ADMIN_EMAIL as a Worker secret. Protect /admin and descendants with Access. Export the database before migrations and verify restoration separately. Never commit local configuration or database exports.

## Netlify (jadavmaths.com)
netlify.toml builds a dist folder with only the student files and holds the lesson feed rule (/api/public). Automatic publishing is locked, so each build waits for Publish deploy in Netlify.

## Login
netlify/edge-functions/login.js runs before every page, game, file and /admin on jadavmaths.com and sends login.html to anyone without a login. The published site talks to the live lessons Worker; branch and preview deploys talk to the trial one (jadav-lessons-dev).

- Students use Google. The Worker checks Google's signed token: right client ID, verified email, and both the hosted domain and the address on SCHOOL_DOMAIN (lessons/settings.js).
- The teacher types an email and password. The Worker compares the email with ADMIN_EMAIL and the password with a salted hash in the teacher table, five tries a minute. /admin on jadavmaths.com then opens the dashboard through the Worker's /site/admin address.
- /admin on the Worker's own address stays behind Cloudflare Access. Set the first password there, or reset a forgotten one: Teacher password asks for no current password on that address.
- A login ends when the browser closes, on Log out, or after 12 hours. Changing the password ends teacher logins on the dashboard.
- The logins table holds a student's school email and the time, nothing else. Rows older than 365 days are deleted.

Settings: SESSION_SECRET (32 or more random characters) must be the same secret in the Worker and in Netlify (Functions scope); without it jadavmaths.com shows "Login is not set up yet". The Worker also needs ADMIN_EMAIL, the TEACHER_LIMIT rule from wrangler.example.toml and migration 0003. GOOGLE_CLIENT_ID is public and lives in lessons/settings.js. No Google client secret is used; never commit one.

## Trial copy
cloudflare/trial.js serves the draft branch at jadav-maths-trial.vivekjadav.workers.dev with the same login check and the trial lessons Worker. Cloudflare builds both from draft: the site with cloudflare/trial.toml, the Worker from wrangler.example.toml. Their SESSION_SECRET values must match.

## Before publishing
Set up every login setting first. The Cloudflare copy of the student site has no login check; index.html sends its visitors to jadavmaths.com, but the copy should be switched off. This repository is public, so anything committed to it can be read on GitHub without a login.
