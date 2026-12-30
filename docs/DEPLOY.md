# Automatic deploys

```mermaid
flowchart LR
  PR[Pull request] --> T[Tests] & B[Security check and build]
  M[Merge to main] --> T2[Tests] & B2[Security check, build, store]
  T2 & B2 --> S[Test copy + smoke test]
  S --> A{You approve}
  A --> P[Live app + a look at the page]
```

| File | What it does |
|---|---|
| `.github/workflows/ci.yaml` | The order of things for this project |
| `.github/workflows/deploy-cloudflare.yaml` | Deploys one finished build to one environment. Reusable: contains nothing about this project |
| `.github/workflows/rollback.yaml` | Goes back to an earlier version, by hand |
| `.github/dependabot.yml` | Weekly updates |
| `wrangler.test.jsonc` | The test copy: own database, files and address. Results are made up, so it costs no AI |
| `scripts/test-copy.mjs` | Creates the test copy |
| `scripts/use-bundle.mjs` | Makes wrangler deploy the finished build instead of building again |
| `scripts/smoke.mjs` | Opens the page; on the test copy it also uploads a made-up file, waits for the result and deletes it |
| `scripts/settings.test.mjs` | Fails if the test copy ever names something of the live app, or if their settings drift apart |

## Set it up once

Until step 5, the pipeline only tests and builds.

**1. The test copy.** `document-intelligence-test` has to exist (`npm run loadtest:setup` in that project). Then:

    npm run testcopy:setup
    npm run smoke

**2. Two Cloudflare tokens.** Dashboard → *Manage account* → *Account API tokens* → *Create*.

`folio-staging`:

| Policy | Permission | For |
|---|---|---|
| Specified Workers: only `folio-portal-test` | Individual Workers: Editor | code, pages, settings, schedule |
| Entire account | Workers Scripts: Read | looking up the Workflow |
| Entire account | D1: Edit | the tables |

`folio-production`:

| Policy | Permission | For |
|---|---|---|
| Entire account | Workers Scripts: Edit | code, pages, settings, Workflow, custom domain |
| Entire account | D1: Edit | the tables |
| Specified zone: only `bhuvan.fyi` | Workers Routes: Edit | the custom domain |

The live app needs more, because Cloudflare does not yet support custom domains with a permission for a single Worker
([limitations](https://developers.cloudflare.com/workers/authorization/workers/)), and wrangler sends the domain along
with every deploy. This token can therefore change every Worker in the account; it stays locked until you approve.

**3. Two environments in GitHub.** *Settings → Environments*:

| | `staging` | `production` |
|---|---|---|
| Required reviewers | none | you |
| Allow administrators to bypass | | off |
| Deployment branches | `main` only | `main` only |
| Secret `CLOUDFLARE_DEPLOY_TOKEN` | `folio-staging` | `folio-production` |
| Secret `CLOUDFLARE_ACCOUNT_ID` | yes | yes |
| Secrets `TEST_COPY_URL`, `TEST_COPY_SECRET` (from `.env.testcopy`) | yes | no |

**4. Protect `main`.** Require a pull request and the checks `test` and `build`, also for administrators.

**5. Switch it on.** *Settings → Secrets and variables → Actions → Variables*: `DEPLOY_ENABLED` = `true`.

## Every day

1. Open a pull request. Merge it when the checks are green.
2. The test copy is updated and checked.
3. GitHub asks for your approval. Approve, and exactly the tested build goes live.

If `main` has moved on by then, the older run refuses to deploy. Approve the newest one.

**Which version is live?** `https://folio.bhuvan.fyi/api/health` names the commit.

**If the live deploy turns red,** the new version may be running all the same: the code goes first, then the schedule,
the Workflow and the domain. Look at `/api/health` before you decide.

**Going back:** *Actions → rollback → Run workflow*, with the version ID from the summary of the deploy. It restores
code, pages and settings, but **no data**. Then undo the commit too, or the next deploy brings the fault back.

**Changing tables:** the tables are updated before the code, so for a moment the old code runs with the new tables.
Only add things. Remove a column in a later deploy, once nothing uses it.

**Together with document-intelligence:** if Folio needs something new from it, deploy document-intelligence first.

## What the smoke test does not show

- **The link to document-intelligence.** The test copy has made-up results. After a change to `worker/analyzer.ts`,
  upload a made-up document to the live app yourself.
- **Signing in.** The test copy has no sign-in; the smoke test makes its own session with the test copy's own secret,
  which is worth nothing in the live app.
- Tariffs and claims. Their rules are covered by the tests.
