# Jadav Maths

The student page in index.html reads published lesson data from the Cloudflare lessons API. The static build copies only index.html and the teaching PDFs and presentations at the repository root. Keep the server sources out of the public asset directory.

## Daily updates
Use the Cloudflare Access protected dashboard to edit lessons and HTTPS links. Select the grade and unit, edit the lesson, choose visibility and optionally set Last Lesson. Save and wait for confirmation before refreshing the student page.

## Backend
The lessons directory contains the Worker, protected dashboard source, migrations and disposable SQLite tests. Use Node 24 and install dependencies with the lockfile. Run node test.mjs inside lessons. For maintenance copy wrangler.example.toml to an ignored wrangler.toml and supply the environment-specific database ID, STUDENT origin, ISSUER and Access AUD settings. Store ADMIN_EMAIL as a Worker secret. Protect /admin and descendants with Access. Export the database before migrations and verify restoration separately. Never commit local configuration or database exports.

## Netlify (jadavmaths.com)
netlify.toml builds a dist folder with only the student files and holds the two routing rules: /api/public (lesson feed) and /admin (dashboard). Keep both rules when changing hosting. Automatic publishing is locked, so each build waits for Publish deploy in Netlify.

## Password page
index.html opens on a password page, whichever page the link points to. Every new visit asks for the password; a refresh, the Back button and returning from a game do not. Only a salted PBKDF2-SHA256 hash is stored, in GATE near the top of index.html; never write the password itself in this public repository. To change it, replace salt and hash with new values (200,000 rounds, 32-byte hash, both in hex). The check runs in the browser, so it does not protect the files themselves: games and teaching files still open from their direct addresses.
