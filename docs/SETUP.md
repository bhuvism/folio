# Folio: setup notes

Public web app ("Folio", a working name): sign in, upload documents, see each
document found and its details. Separate from the email pipeline by design.

`document-intelligence` reads the documents. A Workflow run (`worker/run-job.ts`) names the file in
R2 over a private service binding (`worker/analyzer.ts`), gets a job ID, and sleeps and asks until the
job has ended. It then saves the result and deletes the job there. How many files are read at once is
decided there (`FILES_AT_ONCE`); `concurrency` in `wrangler.jsonc` is only a safety limit, because a
run counts while it sleeps. Tariffs are still read over one open connection (`/analyze/read`).
`ANALYZER: "sample"` switches to made-up results.

## Run locally
    npm install
    cp .dev.vars.example .dev.vars   # set SESSION_SECRET: openssl rand -hex 32
    npm run dev                      # http://localhost:5180

No accounts needed: the database, files and background work are simulated on your machine,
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
token does. Signing out ends all of the user's sessions, on every device: it
raises `users.session_version`, and a session with an older number is refused.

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

## Tariffs
Agreed rates have their own database (`folio-tariffs`) and bucket (`folio-tariffs`).
Only people in the `TARIFF_TEAM` secret see them: `email:role`, separated by commas,
where the role is `upload`, `approve` or `both`. Nobody can approve a tariff they
uploaded or edited, so you need two people, each allowed in by the Access policy.

- `worker/tariff-read.ts` turns a file into rates and rules, and flags what is unclear.
- `migrations-tariffs/` holds the triggers that lock an approved tariff.
- `samples/` holds made-up tariffs for testing. This repository is public: never add a real one.

Add it to a deployed Folio:
1. Deploy `document-intelligence` (it has a new route, `/analyze/read`).
2. `npx wrangler r2 bucket create folio-tariffs`
3. `npx wrangler secret put TARIFF_TEAM`
4. `npm run deploy` (creates the database), then `npm run db:remote` (creates its tables).
5. Test with the samples. Approved tariffs cannot be deleted, so start with an empty
   database before the first real one.
6. Before the first real tariff, lock the bucket. Nothing in it can be deleted after that:
   `npx wrangler r2 bucket lock add folio-tariffs keep-forever "" --retention-indefinite`

## Claim letters
A file with a hospital's bill total and an approved or claimed amount opens with the billing
fields and what does not agree. `shared/claim.ts` works this out from the stored result, so
it also applies to files read earlier. `samples/example-claim-letter.pdf` is a made-up one
with five mistakes in it. Claim letters are health records: they go to Workers AI to be read,
and are deleted like every other upload. This repository is public: never add a real one.

## Claims

`TARIFF_TEAM` also opens **Claims**: everybody listed has it, and the role `claims`
(`name@example.com:claims`) gives it without the Tariffs page. That person still sees the
agreed rates in their results.

- `shared/claim.ts` reads the files, `shared/compare.ts` compares them with the tariff. Both are
  plain code; `worker/claim-store.ts` asks document-intelligence only which item a line is.
- The payer owes the lower of the billed amount and the agreed rate, less discounts,
  non-medical items and co-pay. Non-medical items and co-pay are taken from the letter,
  because the policy sets them, not the tariff.
- Not worked out: GST on rooms, and discounts with a condition such as "if paid within
  15 days". The result says so where the tariff has them.
- **Combined charges** always wait for a person. One line for several agreed items ("Room rent &
  nursing") can be compared with their sum. Several lines under one agreed rate ("Room rent" and
  "Nursing" where the tariff has "Room rent incl. nursing") share that rate, or each have it in full.
  Claims checked before this need **Change the claim** and a new check to get it.
- Claims are deleted with their files after `RETENTION_DAYS`. `USER_DAILY_CLAIMS` limits new ones.
- Deploy document-intelligence first: an older version does not know `/claims/match`,
  or does not report combined charges.

Made-up files to test with, after approving `samples/example-tariff-2026.xlsx`:

| Files in `samples/` | Expected result |
|---|---|
| `example-hospital-bill.pdf` + `example-settlement-letter-short.pdf` | Short by ₹3,420 |
| `example-hospital-bill.pdf` + `example-settlement-letter-balanced.pdf` | Balanced at ₹71,264 |
| `example-claim-letter.pdf`, with "Both are in one file" | Balanced at ₹1,01,000, and five things to check in the review |

## First deploy
Deploy `document-intelligence` first: this Worker links to its `Analyzer` entrypoint.
1. `npx wrangler r2 bucket create folio-uploads` (skip if it exists). The R2 key in
   document-intelligence must be allowed to read that bucket.
2. `npm run db:remote` (after the first `npm run deploy` has created the database)
3. `openssl rand -hex 32 | npx wrangler secret put SESSION_SECRET`
4. `npm run deploy`

After this first time, GitHub can do it: [DEPLOY.md](DEPLOY.md). By hand:

Later releases that add a file to `migrations/`: `npm run db:remote` first, then
`npm run deploy`. The new code needs the new columns.

Moving from an older release: deploy a document-intelligence that knows `/jobs` first. The queue
`folio-jobs` is no longer used. Disconnect it before this deploy, and delete it after:

    npx wrangler queues consumer remove folio-jobs folio-portal
    npm run deploy
    npx wrangler queues delete folio-jobs

## Before opening to the public
Turnstile, privacy policy and terms, legal review, spending alerts.
