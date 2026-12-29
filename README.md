# Folio

Upload a document, and see what it is and what it says.

## 1. Run it locally

You need Node.js 22 or newer. No accounts are needed: the database, files and background work are
simulated on your machine, and results are made up.

```bash
npm install
cp .dev.vars.example .dev.vars
echo "SESSION_SECRET=$(openssl rand -hex 32)" >> .dev.vars
npm run dev
```

Open http://localhost:5180, choose **Continue as test user** and upload a PDF.

To try the tariffs, choose **Tariffs** and upload `samples/example-tariff-2026.xlsx` (made up),
then sign in as **test approver** to approve it. PDFs need the deployed reading service.
To try a claim after that, choose **Claims** and upload `samples/example-hospital-bill.pdf` with
`samples/example-settlement-letter-short.pdf`.

Ask Claude to run it without any hassle.

## 2. How it works, end to end

```text
SIGN IN
Browser
  │  1. Opens /api/auth/access
  ▼
Cloudflare Access
  │  2. Emails a one-time code, then adds a signed token to the request
  ▼
Folio Worker (API)
  │  3. Checks the token and starts its own session (a signed cookie);
  │     signing out ends it on every device
  ▼
UPLOAD
Browser
  │  4. Sends the file, with the user's consent
  ▼
Folio Worker (API)
  │  5. Checks the session, the size and the real file type (PDF, PNG, JPEG)
  │  6. Checks the daily limits, per user and for everybody
  ├──► R2 bucket       7. Stores the file under a random document ID
  ├──► D1 database     8. Adds a row: owner, name, status "queued", expiry date
  └──► Workflow        9. Starts a run with only { documentId }, then answers the browser at once
         │
         ▼
READ (in the background)
Folio Worker (Workflow, one run per file)
  │ 10. Sets the status to "processing"
  │ 11. Sends { bucket, key } over a private service binding, not the internet,
  │     and gets a job ID at once
  ▼
document-intelligence
  │ 12. Puts the job on its list; the app with the fewest files in progress goes first
  │ 13. Reads the file from R2, sorts its pages into documents, copies out the contents.
  │     After a crash or restart it starts the job again by itself
  ▼
Folio Worker (Workflow)
  │ 14. Sleeps, and asks with the job ID every few seconds until the job has ended
  ├──► D1 database    15. Saves the result, status "done", then deletes the job over there
  └──► On an error    16. Sends the file once more if that may help, then status "failed"

SEE THE RESULT
Browser
  │ 17. Asks for the status every 2 seconds
  ▼
Folio Worker (API) ──► D1    18. Returns the result, only to the document's owner
  ▼
Browser
     Each document opens with what it means for you:
       Lab report  → body map, results that need attention first, pages on how to improve them
       Licence, ID → time left, calendar reminder, official renewal page
       Resume      → review for your experience, suggested rewrites, matching jobs on request
                     (Folio Worker ──► Himalayas job search: only a job title and country are sent)
       Claim file  → the hospital's billing fields, with page numbers, and what does not agree
                     (worked out by code from the printed pages; handwriting only raises a check)
       Any other   → summary, key dates and amounts, what it asks of you

TARIFFS (only for the people listed in TARIFF_TEAM)
Browser
  │  a. Uploads the agreed rates: Excel, PDF or a picture
  ▼
Folio Worker
  ├──► R2 bucket, locked      b. Keeps the original file for good
  ├──► Excel                  c. Read by code
  ├──► PDF, picture           c. Read by document-intelligence, which only copies out the pages;
  │                              code compares each row with the text stored in the PDF
  ▼
Draft
  │  d. Unclear, missing and repeated rates are flagged; a person corrects them
  │  e. Somebody who did not upload or edit it approves it
  ▼
Approved version (its own D1 database)
     f. The database refuses any change. A correction is a new version, which ends the old one
     g. A copy is written to the locked bucket
     h. "Which rates applied on this day?" gives one version, or says that there is none

CLAIMS (only for the people listed in TARIFF_TEAM; each sees only their own)
Browser
  │  a. Uploads a hospital bill and its settlement letter
  ▼
document-intelligence
  │  b. Copies out both files. Code fills in the billing fields and the bill lines; where a
  │     letter uses an unknown label, GLM 5.3 points at the printed amount and cannot invent one
  ▼
Review
  │  c. The person corrects the fields. Folio suggests the agreement and the room, and uses
  │     the tariff version that applied on the admission date, not simply the newest
  ▼
Check
  │  d. GLM 5.3 says which agreed item each bill line is, and DeepSeek gives a second opinion.
  │     They get no patient name and no amounts. Where they disagree, or a
  │     line combines several agreed items, or several lines share one, the person decides
  │  e. Code does all the sums: rates, package contents, extra days, second surgery, discounts
  ▼
Result
     f. Balanced, short or over, and by how much, with every line next to its agreed rate.
        Never "balanced" while a line or an amount is still open

CLEAN UP (never touches tariffs)
Hourly timer ──► Folio Worker    18. Deletes documents, claims and their results after 7 days
```
