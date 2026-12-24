# Folio: setup notes

Public web app ("Folio", a working name): sign in, upload claim papers, see each
document found and its details. Separate from the email pipeline by design.

`document-intelligence` reads the documents: the queue consumer tells it which file in
R2 to read, over a private service binding (`worker/analyzer.ts`) and it stores nothing. Files
are read one at a time. `ANALYZER: "sample"` switches to made-up results.

## Run locally
    npm install
    cp .dev.vars.example .dev.vars   # set SESSION_SECRET: openssl rand -hex 32
    npm run dev                      # http://localhost:5180

No accounts needed: the database, files and queue are simulated on your machine,
and results are made up (`ANALYZER=sample` in `.dev.vars`).

## Layout
- `src/` React UI. Colours, font and corners: `src/index.css`.
- `worker/` API (`index.ts`), sign-in, quota, file checks, analysis.
- `shared/types.ts` types used by both. `migrations/` database schema.

## Rules the API enforces
- Every document query is limited to its owner.
- PDF, PNG and JPEG only, judged by content; size limit; consent required.
- A daily limit per user and one for everybody. Deleting does not give quota back.
- Files and results are deleted after `RETENTION_DAYS`, or on request.

## Sign-in: Cloudflare Access
Access asks for an email, sends a one-time code, and decides who gets in. It
guards one path, `/api/auth/access`, so the landing page stays public. The Worker
checks Access's signed token and starts its own session, which ends when that
token does.

Set up in the Cloudflare dashboard, under Zero Trust:
1. **Integrations > Identity providers > Add new**: One-time PIN.
2. **Access controls > Applications > Create new application > Self-hosted and
   private > Add public hostname**: subdomain `folio`, domain `bhuvan.fyi`,
   path `api/auth/access`. Session duration: 1 hour.
3. Add an **Allow** policy: *Emails* for named people, or *Everyone* to let
   anybody with an email address in.
4. In the application's additional settings, copy the **Audience (AUD) tag**.
5. In `wrangler.jsonc` set `ACCESS_AUD` to it and `ACCESS_TEAM_DOMAIN` to
   `<team>.cloudflareaccess.com`, then deploy.

Managing users: add or remove emails in the policy; see and revoke them under
**Team & Resources > Users**. A removed user keeps an open session until it
expires, at most the session duration above. Their documents stay until they
expire. Each user takes a Zero Trust seat.

Locally there is no Access; use "Continue as test user".

Google sign-in is an alternative, off by default: create an OAuth client (Web)
with `https://folio.bhuvan.fyi` as a JavaScript origin, set `GOOGLE_CLIENT_ID`,
and set `GOOGLE_SIGN_IN` to `"true"`.

## First deploy
Deploy `document-intelligence` first: this Worker links to its `Analyzer` entrypoint.
1. `npx wrangler queues create folio-jobs` and
   `npx wrangler r2 bucket create folio-uploads` (skip if they exist). The R2 key in
   document-intelligence must be allowed to read that bucket.
2. `npm run db:remote` (after the first `npm run deploy` has created the database)
3. `openssl rand -hex 32 | npx wrangler secret put SESSION_SECRET`
4. `npm run deploy`

## Before opening to the public
Turnstile, privacy policy and terms, legal review, spending alerts.
