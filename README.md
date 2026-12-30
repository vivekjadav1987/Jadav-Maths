# Jadav Maths

The student page in index.html reads published lesson data from the Cloudflare lessons API. The static build copies only index.html and the teaching PDFs and presentations at the repository root. Keep the server sources out of the public asset directory.

## Daily updates
Use the Cloudflare Access protected dashboard to edit lessons and HTTPS links. Select the grade and unit, edit the lesson, choose visibility and optionally set Last Lesson. Save and wait for confirmation before refreshing the student page.

## Site content
Unit overviews, criteria practice tasks, vocabulary, command words, the competition calendar, tab names and headings are edited in the dashboard, with no publishing. index.html holds the original content; the Worker stores only the differences (site table, lessons/site.js), sends them to students as `site` in /api/public, and index.html lays them over the original (applySite). If they can't load, students see the original or their last copy. Undo last save goes back one save, Back to original drops all changes on that screen.

- A topic's number in its address links it to its explanation, so renaming, moving or removing a topic does not touch the explanation. Topics added in the dashboard start at 101.
- After changing G, META, UNIT_SKILL_GROUPS, TABS, STRIP, HEADINGS, EVENTS, VOCAB, VOCAB_UNITS, PRACTICE, PRACTICE_CHECKS, YEARS or COMMANDS in index.html, run `node defaults.mjs` in lessons/ and commit defaults.js. Do not reorder built-in topics or units there.
- Criteria practice (PRACTICE): texts are plain, one paragraph per line. [[verify]] is a tappable command word, lines that start with | are a table, and [picture: name] is a drawing from PRACTICE_FIGURES. Keep the id of a built-in task, because saved edits and its address use it.
- Word help marks the words of a unit's vocabulary list in its topics. HELP_FORMS holds irregular forms and HELP_SKIP the everyday uses to leave alone. After adding words or topics, read the marked words in context.
- Files uploaded to a lesson are kept in Workers KV (binding FILES) and listed in the files table: PDF, PPTX, DOCX, XLSX, PNG, JPG, up to 20 MB each and 750 MB in total. /files/ addresses need a login.
- The question bank opens from the dashboard at /admin/question-bank, and only the teacher login opens it. The page is lessons/private/question-bank.html. Its questions, answers and pictures are uploaded as a zip with the Update button on that page, which unpacks it in the browser, and are kept in the same KV namespace (lessons/bank.js). They include competition pictures: never commit them here or link to them from student pages. Each upload replaces the one before and uses about one KV write a file (the free plan allows 1,000 a day). The page repeats the colour schemes in index.html, so change both together.

## Backend
The lessons directory contains the Worker, protected dashboard source, migrations and disposable SQLite tests. Use Node 24 and install dependencies with the lockfile. Run node login.test.mjs and node site.test.mjs inside lessons. For maintenance copy wrangler.example.toml to an ignored wrangler.toml and supply the environment-specific database ID, STUDENT origin, ISSUER and Access AUD settings. Store ADMIN_EMAIL as a Worker secret. Protect /admin and descendants with Access. Export the database before migrations and verify restoration separately. Never commit local configuration or database exports.

## Netlify (jadavmaths.com)
netlify.toml builds a dist folder with only the student files. netlify/edge-functions/login.js answers /api/public and /admin. Automatic publishing is locked, so each build of main waits until Publish is clicked in Netlify. To undo a release, publish the earlier version there.

## Login
netlify/edge-functions/login.js runs before every page, game, file and /admin on jadavmaths.com and sends login.html to anyone without a login. The published site talks to the live lessons Worker; branch and preview deploys talk to the trial one (jadav-lessons-dev).

- Students use Google. The Worker checks Google's signed token: right client ID, verified email, and both the hosted domain and the address on SCHOOL_DOMAIN (lessons/settings.js).
- Students without a school Google account can use an email and password on the same page. The teacher makes these in the dashboard under Temporary logins, each with a last day (Japan time). The passes table holds the email, a salted hash and the end time. Five tries a minute for each email from one place. Removing one, or giving it a new password, ends it at the next page opened.
- The teacher types an email and password. The Worker compares the email with ADMIN_EMAIL and the password with a salted hash in the teacher table, five tries a minute. /admin on jadavmaths.com then opens the dashboard through the Worker's /site/admin address.
- /admin on the Worker's own address stays behind Cloudflare Access. Set the first password there, or reset a forgotten one: Teacher password asks for no current password on that address.
- A login ends when the browser closes, on Log out, or after 12 hours. Changing the password ends teacher logins on the dashboard.
- The logins table holds the email a student logged in with and the time, nothing else. Rows older than 365 days are deleted.

Settings: SESSION_SECRET (32 or more random characters) must be the same secret in the Worker and in Netlify (Functions scope); without it jadavmaths.com shows "Login is not set up yet". The Worker also needs ADMIN_EMAIL, the TEACHER_LIMIT rule from wrangler.example.toml and migrations 0003, 0004 and 0005, and a KV namespace whose ID replaces FILES_NAMESPACE_ID (without it, uploads say they are not set up). GOOGLE_CLIENT_ID is public and lives in lessons/settings.js. No Google client secret is used; never commit one.

## Live lessons Worker
Cloudflare builds jadav-lessons-prod from main whenever something in lessons/ changes there, so apply new migrations to the jadav-lessons-prod database before copying draft to main. The student site changes only when a deploy is published in Netlify.

## Trial copy
cloudflare/trial.js serves the draft branch at jadav-maths-trial.vivekjadav.workers.dev with the same login check and the trial lessons Worker. Cloudflare builds both from draft: the site with cloudflare/trial.toml, the Worker from wrangler.example.toml. Their SESSION_SECRET values must match.

## Before publishing
Set up every login setting first. The Cloudflare copy of the student site has no login check; index.html sends its visitors to jadavmaths.com, but the copy should be switched off. This repository is public, so anything committed to it can be read on GitHub without a login.
