# Folio

[![ci](https://github.com/bhuvism/folio/actions/workflows/ci.yaml/badge.svg)](https://github.com/bhuvism/folio/actions/workflows/ci.yaml)

Upload a document, and see what it is and what it says. Upload a hospital bill with the insurer's
settlement letter, and see **whether the claim was paid as agreed, and if not, on which line**.

AI reads the pages. But a wrong amount that looks right is worse than none, so the main question
here is **what AI may decide, and what it may not**.

TypeScript · React · Hono · Cloudflare Workers, Workflows, D1, R2 and Access

| A claim, checked against the agreed rates | A lab report, sorted by what needs attention |
|---|---|
| ![A claim that was paid 3,420 rupees short, with the reasons](docs/images/claim.png) | ![A lab report with a body map and the results outside their range](docs/images/lab-report.png) |

All data in the pictures is made up.

## Who decides what

| Step of a claim check | Done by |
|---|---|
| Copy out what the pages say | AI |
| Find the fields: bill total, deductions, tax | Code. For a label it does not know, AI points at a printed amount and cannot write one |
| Confirm or correct the fields | A person |
| Choose the rates that applied on the admission date | Code suggests, a person confirms |
| Say which agreed item each bill line is | Two AI models, separately |
| Settle a line where they disagree, or that combines charges | A person |
| Rates, packages, extra days, discounts, the result | Code |

Folio never says "balanced" while a line or an amount is still open.

## Architecture

```mermaid
flowchart LR
    browser["Browser<br/>React"]
    access["Cloudflare Access<br/>one-time code"]
    api["Folio Worker<br/>API"]
    flow["Workflow<br/>one run per file"]
    files[("R2<br/>uploads")]
    db[("D1<br/>documents, claims")]
    tariffs[("D1 + R2<br/>agreed rates")]
    di["document-intelligence<br/>reads the pages"]
    browser -->|"sign in"| access
    access --> api
    browser -->|"upload, then ask for the status"| api
    api --> files
    api --> db
    api --> tariffs
    api -->|"start, with only an ID"| flow
    flow -->|"send the job, sleep, ask"| di
    di -->|"read the file"| files
    flow -->|"save the result"| db
```

[document-intelligence](https://github.com/bhuvism/document-intelligence) is a service of its own,
reached over a private link. It holds the AI, the waiting line and the load tests.

Every step, for documents, tariffs and claims: [docs/HOW-IT-WORKS.md](docs/HOW-IT-WORKS.md).

## Decisions and their price

**Two models must agree on a bill line.** Hospitals and insurers name the same thing differently. If
both models pick the same agreed item, the line counts as sure; if not, a person chooses. They get no
patient name and no amounts.
*Price:* two calls instead of one, and some lines that one model had right still wait for a person.

**The database guards the agreed rates, not only the app.** Triggers refuse any change to an approved
tariff, an approval by somebody who uploaded or edited it, and two versions for the same day. A bug in
the app cannot get around them.
*Price:* even a typing mistake needs a new version, and a second person.

**A background run per file, which sleeps.** The upload is answered at once. The run sends a job, sleeps
and asks again, so no connection stays open for minutes, and after an interruption it goes on with the
same job.
*Price:* a result is noticed a few seconds late.

**Signing out ends every session.** A signed cookie alone stays valid until it expires, even if somebody
copied it. So each user has a session number in the database, and signing out raises it.
*Price:* one database read per request, and signing out on the phone also signs out the laptop.

**Files are kept for a week.** These are private papers. Documents, claims and their results are deleted
after 7 days or when the user says so. Agreed rates are kept.
*Price:* somebody who comes back later has to upload again.

## Results

- **Live, with real AI:** 30 three-page files uploaded at once were all ready after 1 min 44 s. None failed.
- **Claims, with made-up files:** the examples come out at the expected amount, to the rupee. The tests
  check this without AI.

How the reading service was scaled from 10 to 28 files a minute is in
[its README](https://github.com/bhuvism/document-intelligence#results).

## Try it

You need Node.js 24, and no accounts. Database, files and background work run on your machine, and
the reading results are made up:

```bash
npm ci
cp .dev.vars.example .dev.vars
echo "SESSION_SECRET=$(openssl rand -hex 32)" >> .dev.vars
npm run dev
```

Open http://localhost:5180, choose **Continue as test user** and upload any PDF.

**To check a claim**, with the made-up files in `samples/`:

1. In **Tariffs**, upload `example-tariff-2026.xlsx`.
2. Sign out, sign in as **test approver**, and approve it. Nobody can approve their own upload.
3. In **Claims**, upload `example-hospital-bill.pdf` and `example-settlement-letter-short.pdf`.
4. Look through the fields and start the check. The claim is **₹3,420 short**.

The tests need no accounts either: `npm test`.

Deploying, sign-in and all rules: [docs/SETUP.md](docs/SETUP.md). The pipeline: [docs/DEPLOY.md](docs/DEPLOY.md).

## Not done yet

- **Not open to the public.** A privacy policy, a legal review and protection against bots come first.
- **Few real claims.** The matching was checked almost only on made-up bills. Real ones will use names nobody thought of.
- **Tax on rooms and conditional discounts** are not calculated. The result says so where a tariff has them.
- **Summaries of ordinary documents** are built, but switched off in the current settings (`explain` in
  `wrangler.jsonc`), because they use the model with the lowest limit. Lab reports and resumes still get
  their explanations.
- **No automatic test of the pages in a browser.** The tests cover the rules, sign-in and background work.

## Where to look

| | |
|---|---|
| [shared/compare.ts](shared/compare.ts) | the sums of a claim check, and when a person is asked |
| [migrations-tariffs/](migrations-tariffs) | the triggers that guard agreed rates |
| [worker/run-job.ts](worker/run-job.ts) | the background run |
| [worker/auth.ts](worker/auth.ts) | sign-in, sessions and signing out |
