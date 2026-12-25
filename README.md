# Folio

Upload a document, and see what it is and what it says.

## 1. Run it locally

You need Node.js 22 or newer. No accounts are needed: the database, files and queue are
simulated on your machine, and results are made up.

```bash
npm install
cp .dev.vars.example .dev.vars
echo "SESSION_SECRET=$(openssl rand -hex 32)" >> .dev.vars
npm run dev
```

Open http://localhost:5180, choose **Continue as test user** and upload a PDF.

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
  │  3. Checks the token and starts its own session (a signed cookie)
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
  └──► Queue           9. Sends only { documentId }, then answers the browser at once
         │
         ▼
READ (in the background)
Folio Worker (queue consumer)
  │ 10. Sets the status to "processing"
  │ 11. Sends { bucket, key } over a private service binding, not the internet
  ▼
document-intelligence
  │ 12. Reads the file from R2, sorts its pages into documents, copies out the contents
  │ 13. Returns the result and stores nothing
  ▼
Folio Worker (queue consumer)
  ├──► D1 database    14. Saves the result, status "done"
  └──► On an error    15. Tries again, up to 4 times in total, then status "failed"

SEE THE RESULT
Browser
  │ 16. Asks for the status every 2 seconds
  ▼
Folio Worker (API) ──► D1    17. Returns the result, only to the document's owner
  ▼
Browser
     Each document opens with what it means for you:
       Lab report  → body map, results that need attention first, pages on how to improve them
       Licence, ID → time left, calendar reminder, official renewal page
       Resume      → review for your experience, suggested rewrites, matching jobs on request
                     (Folio Worker ──► Himalayas job search: only a job title and country are sent)
       Any other   → summary, key dates and amounts, what it asks of you

CLEAN UP
Hourly timer ──► Folio Worker    18. Deletes files and results older than 7 days
```
