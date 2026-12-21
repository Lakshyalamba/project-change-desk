# Project Change Desk

A full-stack MVP for the FUTÉ developer assessment. React and Vite provide the interface, Express runs the API, and Neon PostgreSQL stores project data. Gemini proposes document changes for review. **Gemini replaces the OpenAI integration specified in the assessment.**

## Local setup

Use Node.js 24 LTS and npm. Install dependencies from the project directory.

```sh
npm ci
```

Copy [.env.example](.env.example) to a private local `.env` file. Set `DATABASE_URL` to the Neon pooled URL and `DATABASE_URL_UNPOOLED` to the direct URL for the same database. For a local PostgreSQL server, `DATABASE_URL` alone is enough. Set the four password variables with separate passwords of 12–256 characters. [Neon connection pooling](https://neon.com/docs/connect/connection-pooling)

| Account | Sign-in username | Password variable | Project |
| --- | --- | --- | --- |
| Alpha Designer | `alpha-designer` | `ALPHA_DESIGNER_PASSWORD` | Cedar Heights |
| Alpha Reviewer | `alpha-reviewer` | `ALPHA_REVIEWER_PASSWORD` | Cedar Heights |
| Alpha Marketing | `alpha-marketing` | `ALPHA_MARKETING_PASSWORD` | Cedar Heights |
| Beta Reviewer | `beta-reviewer` | `BETA_REVIEWER_PASSWORD` | Maple Court |

Keep `.env` private. The seed command creates the PostgreSQL schema and saves salted password hashes. Running it again preserves existing users, passwords, and branding. The API uses the database hashes after seeding.

```sh
npm run seed
```

Start the API and Vite in separate terminals.

```sh
npm run server
```

```sh
npm run dev
```

Open `http://127.0.0.1:5173`. Vite forwards `/api` to the local API at port 3001. The previous local SQLite file can be kept as an archive. The seed command provisions the same demo accounts in PostgreSQL from your private password variables. It does not import SQLite data.

```sh
npm test
npm run lint
npm run build
```

To test the built frontend and API through one process, stop the development API and run `npm start`. Open `http://127.0.0.1:3001` and check `/healthz`. Local startup uses loopback and defaults to port 3001. Use `PORT` to change the port for the standalone Express server.

## Deploy manually to Vercel and Neon

1. Create or select a **Neon Free** database and copy its pooled and direct URLs into your private local environment. Run `npm run seed` from the project root before deploying. Use the direct URL for setup and preserve the TLS options supplied by Neon. [Neon Free plan](https://neon.com/docs/introduction/plans), [Neon connection pooling](https://neon.com/docs/connect/connection-pooling)
2. Use a **Vercel Hobby** project for the personal, non-commercial assessment demo. Use Node 24, the **Vite** preset, and Fluid Compute. [vercel.json](vercel.json) builds the frontend into `dist/` and sends `/api/*` and `/healthz` to the Express Node function. The frontend’s existing hash navigation works from the static root. [Vercel Hobby](https://vercel.com/docs/plans/hobby), [Vite on Vercel](https://vercel.com/docs/frameworks/frontend/vite)
3. Set `DATABASE_URL` to the pooled URL in Vercel's server environment. Keep the direct URL and seed passwords local. Set `APP_ORIGIN` to the public HTTPS origin or enable Vercel system variables and use the origin selected from those variables. Vercel uses the production project URL for production and the deployment URL for previews. Omit the Gemini key for a free-tier-only deployment. [Vercel system environment variables](https://vercel.com/docs/environment-variables/system-environment-variables)
4. Start the deployment manually when ready. Open the HTTPS URL, check that `/healthz` returns HTTP 200 with `{"status":"ok"}`, and sign in. Check that Alpha and Beta are scoped to the correct projects. Use a separately seeded Neon branch if you enable a preview environment with writable data.

## Gemini configuration

The existing integration uses `GEMINI_API_KEY` and `GEMINI_MODEL=gemini-3.1-pro-preview` in the server environment. It accepts this exact Pro model ID and makes one request per attempt. **Live comparison is unavailable under the free-tier-only constraint** because the model requires paid API access. With the key unset, uploads still save their versions and the comparison displays a configuration message. The local tests exercise the full review workflow with simulated Gemini responses. [Gemini 3.1 Pro model and pricing](https://aistudio.google.com/docs/models/gemini-3.1-pro-preview)

Keep the key in server-side configuration and out of Git. The Express backend sends it in an API request header. The browser receives comparison results and user-facing status messages. Use the synthetic assessment files for this demo, since Gemini receives the full text of both versions. [Google API key guidance](https://aistudio.google.com/docs/api-key)

## Try the assessment fixtures

For the hosted free-tier check, verify sign-in, both organisation workspaces, and that uploads save their versions. The live comparison steps below require access to the configured Gemini Pro model.

1. Sign in as the Alpha Designer. In **Documents**, upload [alpha-project-a-v1.txt](sample-data/alpha-project-a-v1.txt), then [alpha-project-a-v2.txt](sample-data/alpha-project-a-v2.txt).
2. Check the version history for both filenames, version numbers, uploaders, and timestamps. Gemini should propose changes to the facade, clubhouse area, and sales gallery opening. Open **Evidence and impact** to inspect the quoted evidence, department, suggested action, and uncertainty.
3. If comparison fails or times out, select the same pair in **Documents** and click **Retry Gemini comparison** as the designer or reviewer. Both versions are already saved. A completed comparison cannot be run again.
4. Sign out and sign in as the Alpha Reviewer. In **Reviews**, enter a comment and approve or reject a pending change. **Documents** shows the saved reviewer name, comment, timestamp, and decision. A reviewer can change the decision there with a new comment.
5. Open **Alerts** to see the alerts created by approvals. Sign in as the Alpha Marketing user to check that **Reviews** and **Documents** show approved changes and **Alerts** shows alerts addressed to Marketing. If an approval is reversed, the change and its alert disappear from Marketing’s view.
6. Sign in as the Beta Reviewer. The workspace shows Maple Court. [beta-project-b-v1.txt](sample-data/beta-project-b-v1.txt) is the standalone Beta fixture. The seeded Beta account has review access, so Maple Court starts with an empty version history.

## Organisation onboarding and branding

Alpha and Beta use the same routes, screens, and seed logic. [Organisations, projects and demo accounts](server/demo-organisations.js) are listed together. To provision a local organisation, add its configuration with unique organisation IDs, project IDs, and usernames. Set the account password variables privately and run `npm run seed` again. Existing account passwords and organisation branding are preserved.

The org name and accent colour are stored in `organisations.name` and `organisations.brand_color`. The signed-in organisation's name and accent appear in the sidebar. To change an existing accent, run this statement in Neon's SQL editor against the app's database, then reload the workspace.

```sql
UPDATE organisations SET brand_color = '#19675f' WHERE id = 'beta';
```

## Architecture

```mermaid
flowchart LR
    Browser["Browser running React"] <-->|HTTPS| Edge["Vercel"]
    Edge -->|serves HTML and assets| Build["Vite build in dist/"]
    Edge <-->|API and health routes| Express["Express Node function"]
    Express <-->|pooled connection| Postgres["Neon PostgreSQL"]
    Express <-->|TXT comparison and structured result| Gemini["Gemini API"]
```

- Vercel serves static assets and the Express API on the same HTTPS origin. The API uses secure session cookies and accepts browser writes from the configured origin. `/healthz` checks that the PostgreSQL schema can be queried. [Vercel Node.js runtime](https://vercel.com/docs/functions/runtimes/node-js)
- The Express API checks the session, organisation, and applicable role on every protected request. Designers upload, reviewers make decisions, and Marketing sees approved changes only. Login verifies a salted scrypt password hash and issues an expiring HttpOnly, SameSite cookie. PostgreSQL stores a digest of the session token. [OWASP password storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html), [OWASP session management guidance](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)
- PostgreSQL stores the original TXT content, version metadata, comparison status, changed values, and review decisions. The API saves each version before contacting Gemini. Row locks serialize uploads and decisions for the same project or change. A database claim prevents concurrent Gemini retries across function instances.
- The API requests JSON and validates the fields and both verbatim evidence quotes. It commits valid changes as **Pending** in one transaction. The request times out after 45 seconds. Provider errors and invalid results leave the saved pair available for manual retry. Existing rule-based results and their review decisions remain in version history. [Gemini structured output documentation](https://aistudio.google.com/docs/structured-output)
- Reviewers submit a comment of 1–600 characters with each new decision. PostgreSQL stores the reviewer ID and display name, decision, comment, and timestamp. Approvals create an alert in the same transaction. A repeated submission of the same decision and comment by the same reviewer creates no duplicate.
- Alerts use the comparison's affected department. For Marketing users, the server shows active alerts from their own organisation whose department label includes the word **Marketing**, including labels such as **Sales and Marketing**. Reviewers and designers see their organisation's active alerts. A rejection creates no alert and hides any earlier approval alert. The database keeps prior decisions and their alert rows.

## Database schema

The PostgreSQL schema is defined in [server/schema.sql](server/schema.sql) and applied by `npm run seed`.

| Table | Keys and stored data |
| --- | --- |
| `organisations` | `id` primary key, name, brand colour |
| `projects` | `id` primary key, `organisation_id` foreign key, name, project code |
| `users` | `id` primary key, `organisation_id` foreign key, unique username, display name, role, password salt and hash |
| `sessions` | `token_hash` primary key, `user_id` foreign key, expiry |
| `document_versions` | `id` primary key, project and uploader foreign keys, filename, TXT content, upload time. The project and version-number pair is unique. |
| `version_comparisons` | `version_id` primary and foreign key, comparison status, failure message, active attempt token and expiry |
| `changes` | `id` primary key, `version_id` foreign key, line or result number, old and new values, current status, AI details as JSONB |
| `review_decisions` | `id` primary key, change and reviewer foreign keys, reviewer name snapshot, status, comment, decision time |
| `department_alerts` | `decision_id` primary and foreign key, department label, Marketing visibility flag |

## Limitations and incomplete assessment items

- The service is intended for a synthetic-data demo. Internet-facing production use still needs sign-in abuse protection, monitoring, and operational secret management. Account provisioning is via the seed command. Self-service registration, password reset, MFA, and account administration are outside this MVP.
- Each project has one version stream. UTF-8 TXT files must contain non-whitespace text and fit within 128 KiB and 2,000 lines. Text-based PDF ingestion, multiple document streams, and downloading stored originals are outside this MVP.
- The UI shows the latest decision and comment to reviewer and designer accounts. A decision history viewer is outside this MVP. Older decisions retain their timestamps and use the recorded reviewer's account name where a name snapshot was unavailable.
- Alerts are in-app and update when the workspace reloads. Earlier approvals are kept without backfilled alerts. Rule-based changes without a department use **General** when approved. Routing uses the department label and does not support aliases, subscriptions, or read receipts. Decisions do not publish a new project brief.
- Gemini output still requires human review. The application verifies that the quotes appear in the briefs. It cannot guarantee that the change, department, or impact is correct or that all changes were found. Each attempt accepts up to 40 changes and uses an 8,192-token output budget. API charges depend on the configured project's Google pricing and token usage. The app does not track those charges.
- Branding uses a database-configured name and sidebar accent. Logo uploads, approval policy configuration, and a self-service organisation onboarding flow are outside this MVP.
- Neon Free quotas and compute wake-up can affect availability and latency. An interrupted Gemini attempt becomes retryable after its two-minute database claim expires. General migration tooling and an automated SQLite import are outside this MVP.
- Live Neon connectivity and Vercel routing still need a hosted check. The health endpoint checks database availability and does not exercise sign-in or Gemini.

## Verification and assistance

The automated tests exercise Express and PostgreSQL SQL in-process using PGlite, with simulated Gemini responses. They cover health, secure sessions, route forwarding, approval and alert persistence, Beta isolation, and concurrent retry protection. They require zero hosted credentials or paid services. The assessment documents live in [sample-data](sample-data/).

An AI coding assistant helped build and verify the prototype. Third-party code includes React, Vite, Express, node-postgres, PGlite for tests, Lucide React, and ESLint tooling. Dependency versions are recorded in `package-lock.json`.
