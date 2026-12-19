# ComplAI

A campus grievance workspace for students, assigned authorities and administrators. A student enters a location and describes the problem. ComplAI routes the report, retains the original wording and shows the reporting student a timeline.

## Run the local demo

Install Node.js 24. Open a terminal in this folder.

```sh
npm ci
npm run setup
npm run dev
```

Open http://localhost:3000. Local demo logins (password is the name + `123`): **admin** / `admin123`, **staff** / `staff123` (Facilities), **itstaff** / `itstaff123` (IT), **student** / `student123`, **student2** / `student123`. Local setup is idempotent; delete `.local/complai.db` and run setup again for a fresh demo. The SQLite database is stored in .local and excluded from Git. To verify the application run `npm test` and `npm run build`.

## Deploy to Vercel for a classroom demonstration

1. Create a Supabase Free project. Copy the **transaction pooler** PostgreSQL connection string from Connect. Replace the password placeholder with the URL-encoded database password. Use TLS with certificate verification. Use a dedicated project for this application.
2. Copy .env.example to .env.local. Set DATABASE_URL to the connection string and provide ADMIN_LOGIN and a unique ADMIN_PASSWORD of at least 12 characters.
3. Run `npm run setup` locally against that database. This creates the schema, starter categories and administrator. Hosted setup creates no shared demo credentials. Keep .env.local private.
4. Import the project repository into Vercel Hobby using the Next.js preset and Node 24. Set DATABASE_URL in Vercel's server environment, then deploy. The hosted runtime requires PostgreSQL. Use the generated vercel.app address.
5. Sign in as the administrator and use Settings → People to create staff and student accounts (there is no public sign-up). Set a category's authority before submitting the test reports. Check issue visibility in separate browser profiles.

Vercel Hobby is for personal, non-commercial projects and has usage limits. Supabase Free includes 500 MB of database storage and may pause after a week of inactivity. Resume the database before the presentation. This configuration requires no paid API calls, email provider, domain or scheduled worker. [Vercel plan](https://vercel.com/docs/plans/hobby) · [Supabase plan](https://supabase.com/pricing)

## Architecture and data model

The Next.js client calls a same-origin POST endpoint. The server authenticates the opaque session cookie, scopes database queries to the current user and processes changes in a transaction. Passwords use salted scrypt hashes. The server stores only session-token digests. Only administrators create accounts (Settings → People), choosing student or staff; they can also switch a person between student and staff and reset passwords. Anyone can change their own password from the profile panel. Sign-in works without email delivery.

Users own submissions and receive authority assignments. Each report belongs to one issue. Issues carry location, category, priority, assignee and resolution target. Categories store department routing rules. Events record actor, timestamp, transition and explanation. Student evidence is private to its author and authorized staff. Staff progress notes are shared with reporting students. A separate administrative log records authority grants and routing changes.

PostgreSQL uses a transaction-level advisory lock and an active-fingerprint uniqueness constraint. SQLite uses an immediate write transaction. This deliberately serializes requests for a small demo. Larger installations would need finer-grained locking.

## Processing and OpenAI tool use

The English-language processor maps phrases to campus concepts and fault types. A compatible category, normalized specific location and fault can consolidate two reports. Reports with uncertain location or fault stay separate. The master title describes the common issue. Each student's full text remains available to authorized staff. Different recognized concerns in separate clauses can produce a linked issue. Administrators can change classifications, adjust priority, split reports and merge issues.

Safety signals trigger critical priority. Disruption and recurrence language increase priority. Three distinct students can raise a confirmed fault to high priority. Deadlines and escalation are checked when someone opens or refreshes a dashboard. Updates appear in the workspace. Classification is deterministic and can misread negation, ambiguous locations, unfamiliar expressions or multiple faults. Staff should review the results.

The optional voice workflow uses OpenAI Whisper Tiny English via Transformers.js and the Xenova ONNX conversion. Choose a recording of up to 90 seconds in New report. The browser decodes and resamples the audio, runs speech recognition in a worker and inserts editable text. The first use downloads the inference library and model. This requires network access, browser WebAssembly support and enough memory. Audio is processed locally. Review the transcript before submitting. [Model card](https://huggingface.co/Xenova/whisper-tiny.en)

Codex assisted with design, implementation and verification. The presenting team should review the source, demonstrate the workflow and acknowledge this assistance.

## Presentation walkthrough

| Step | Demonstration | Expected result |
|---|---|---|
| 1 | As student, enter “The display system stopped functioning. Our lectures are delayed.” at Room 204 | Consolidates with the seeded projector outage and preserves the delay observation |
| 2 | Submit the same text at Room 205 | Creates a separate issue |
| 3 | As faculty, open the Room 204 issue and record a repair | Students see the status and public progress note |
| 4 | As student, reopen a resolved issue with an explanation | Timeline records the transition |
| 5 | As admin, inspect the register, route a proposed category or split a grouped report | Role-specific management and audit records |
| 6 | Upload a short English recording, review its transcript and submit | Demonstrates local OpenAI speech recognition on a supported device |

The automated suite exercises the deterministic engine and database workflow using an isolated SQLite database. The deployment and browser speech workflow require separate checks with a live Supabase project and a downloaded model. The demo contains fictional accounts and reports.

