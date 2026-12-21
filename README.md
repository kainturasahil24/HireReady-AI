# HireReady AI

AI-powered career preparation platform. HireReady AI analyzes resumes, matches resumes with job descriptions, improves resume content, runs mock interviews and builds career roadmaps.

This repository contains the **project foundation**: landing page, dashboard layout, all eight dashboard sections, reusable UI components, API routes with input validation, the Gemini service layer, the PostgreSQL + Prisma data layer, and email/password authentication with private user workspaces.

## Tech stack

- Next.js 16 (App Router, `proxy.ts` route guard) + TypeScript (strict)
- Tailwind CSS v4 with design tokens (navy, blue, purple)
- shadcn/ui-style components built on Radix UI primitives
- PostgreSQL + Prisma ORM 7 (driver adapter: `@prisma/adapter-pg`)
- Zod for request and AI output validation
- Gemini API (`@google/genai`) — server side only
- `unpdf` (PDF.js) for PDF text extraction — server side only
- `yauzl` and `mammoth` for DOCX archive checks and text extraction — server side only
- `bcryptjs` for password hashing, `jose` for signed session tokens
- Recharts for charts

## Getting started

```bash
# 1. Install dependencies (runs prisma generate automatically)
npm install

# 2. Create your local env file
cp .env.example .env.local

# 3. Add values to .env.local
#    DATABASE_URL   - PostgreSQL connection string
#    GEMINI_API_KEY - from https://aistudio.google.com/apikey
#    GEMINI_MODEL   - optional, default gemini-3.5-flash-lite
#    AUTH_SECRET    - at least 32 random characters (session cookie signing)
#    MIGRATION_DATABASE_URL - production migration connection (required in production)
#    APP_URL        - public HTTPS origin in production (password reset and verification links)
#    GEMINI_API_KEY - optional: enables AI features
#    EMAIL_*        - optional: Resend API key, verified sender address, provider name

# Generate a secret on Windows Git Bash, macOS or Linux:
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

# 4. Apply migrations and generate the Prisma client
npm run db:deploy

# 5. Start the app
npm run dev
```

Open http://localhost:3000.

No local PostgreSQL? Run `npx prisma dev -d`. It starts a local Prisma Postgres server and prints the `DATABASE_URL` to use.

### Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the development server |
| `npm run build` | Production build |
| `npm run start` | Start the production server |
| `npm run lint` | Run ESLint |
| `npm run typecheck` | Run the TypeScript check |
| `npm run db:generate` | Generate the Prisma client |
| `npm run db:migrate` | Create and apply a Prisma migration |
| `npm run db:deploy` | Apply migrations in production |
| `npm run db:studio` | Open Prisma Studio |

## Migration commands

```bash
# Check that every migration is applied
npx prisma migrate status

# Apply existing migrations (CI, production, existing dev database)
npm run db:deploy

# Create a new migration after a schema change (local development)
npm run db:migrate -- --name describe_the_change

# Regenerate the typed client after pulling schema changes
npm run db:generate
```

Note: `prisma dev` (local Prisma Postgres) can fail shadow-database checks with
`P3006` on `migrate dev`. In that case make the migration SQL with
`prisma migrate diff` and apply it with `prisma migrate deploy`, as was done
for `20261216120000_auth_and_domain_models` and
`20261216190000_resume_upload_metadata`.

## Database backups

The project includes a Windows PowerShell backup script at `scripts/backup-db.ps1`.
It reads `DATABASE_URL` from the process environment or `.env`, creates a
timestamped custom-format dump, verifies it with `pg_restore --list`, keeps 14
days of matching development backups, and writes status-only logs to
`D:\db-backups\backup.log`. It never restores a database and never prints secrets.

Run it manually:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts\backup-db.ps1
```

Optional settings (in `.env` or the process environment):

- `BACKUP_DIR` (default `D:\db-backups`)
- `BACKUP_RETENTION_DAYS` (default `14`)
- `PG_BIN` (default `C:\Program Files\PostgreSQL\19\bin`)

Development backups use the `hireready-dev-` prefix. Production backups should use
a different prefix and connection string and should run against the production
database only.

## Folder structure

```
prisma/
  schema.prisma              Database models (User, Resume, JobDescription,
                             ResumeAnalysis, InterviewSession, InterviewAnswer,
                             CareerRoadmap, UserSettings)
  migrations/                SQL migrations
prisma.config.ts             Prisma CLI config (loads .env)
src/
  proxy.ts                   Route guard: sends signed-out visitors to /login,
                             signed-in visitors away from /login and /signup
  app/
    page.tsx                 Landing page
    layout.tsx               Root layout, fonts, toaster
    globals.css              Design tokens (navy, blue, purple) and utilities
    not-found.tsx            404 page
    (auth)/
      layout.tsx             Navy sign-in shell with logo
      login/page.tsx         Sign in
      signup/page.tsx        Create account
    (dashboard)/
      layout.tsx             Dashboard shell (sidebar + top bar)
      dashboard/
        page.tsx             Overview
        resume-analyzer/
        job-matcher/
        resume-improver/
        mock-interview/
        career-roadmap/
        results/             Results list + results/[id] detail
        settings/
        loading.tsx          Route loading skeleton
        error.tsx            Route error boundary
    api/
      health/route.ts        Integration status (safe booleans only)
      auth/signup/route.ts   POST create account + start session
      auth/login/route.ts    POST check credentials + start session
      auth/logout/route.ts   POST clear session cookie
      auth/me/route.ts       GET signed-in user
      resumes/route.ts       GET list uploaded PDF and DOCX resumes (own records only)
      resume/upload/route.ts  POST PDF or DOCX upload, validation, text extraction
      resume/analyze/route.ts POST analyze uploaded resume or pasted text
      resume/improve/route.ts
      jobs/match/route.ts    POST deterministic skill check + AI relevance
      interview/start/route.ts
      interview/answer/route.ts
      roadmap/route.ts
      results/route.ts       List + overview counts (own records only)
      results/[id]/route.ts  Result detail (own records only)
      settings/route.ts      GET + PUT settings (own settings only)
  components/
    ui/                      Reusable primitives (button, card, input, select, ...)
    shared/                  Empty, error and loading states, logo, score gauge
    marketing/               Landing page sections
    dashboard/               Sidebar, dashboard shell, user menu (sign out)
    auth/                    Sign-in / sign-up form
    features/                One component per AI workflow + settings/results
    results/                 Result views, charts and result renderer
  hooks/
    use-analysis-task.ts     Loading/success/error state for AI requests
  lib/
    env.ts                   Server env access (never imported by the client)
    db.ts                    Prisma client singleton (null when not configured)
    auth/
      constants.ts           Cookie name, lifetime, guarded routes
      password.ts            bcrypt hashing, verification, timing helper
      token.ts               Sign and verify the session JWT (jose)
      session.ts             Cookie read/write, getCurrentUser, requireUser
      errors.ts              Typed auth errors (401 / 503)
    ai/
      gemini.ts              Server-side Gemini gateway (validated JSON)
      schemas.ts             Zod schemas for AI output
      errors.ts              Typed AI errors
      features/              One prompt module per workflow
    resume/
      constants.ts           Shared upload limits (4 MB, 20 pages, 150 min chars)
      errors.ts              Typed PDF and DOCX errors mapped to safe API responses
      pdf.ts                 MIME, signature, size and text extraction (unpdf)
      docx.ts                DOCX archive checks and text extraction (yauzl, mammoth)
      types.ts               Shared extracted resume result type
      ats-score.ts           Transparent HireReady ATS heuristic (v1)
    jobs/
      constants.ts           Skill weights and match formula constants
      skill-matcher.ts       Deterministic skill and alias matching (no AI)
      scoring.ts             Skill verification + match percentage calculation
    validations/schemas.ts   Zod schemas for API input (auth, forms, AI, queries)
    server/
      results.ts             Save + list results, scoped by user id
      resumes.ts             Save/list uploaded resumes + find existing analysis
      analysis-lock.ts       In-process lock for interview routes only
      operation-lock.ts      PostgreSQL-backed cross-instance operation lock
      interviews.ts          Interview session + answer rows, scoped by user id
      settings.ts            Settings read/write, keyed by user id
    http.ts                  API response helpers and error mapping
    api-client.ts            Typed fetch wrapper for the browser
    api-types.ts             Shared request/response types
    result-meta.ts           Labels, icons and routes per result type
    navigation.ts            Sidebar navigation config
    utils.ts                 cn() and formatting helpers
```

## Database schema

| Model | Key fields | Relations and rules |
| --- | --- | --- |
| `User` | `id`, `email` (unique), `name`, `passwordHash`, timestamps | One user has many resumes, job descriptions, analyses, interview sessions and roadmaps; one settings row |
| `UserSettings` | `id` (= user id), `fullName`, `email`, `targetRole`, `experienceLevel`, `weeklyHours`, `emailUpdates`, `interviewReminders` | 1:1 with `User`, cascade delete |
| `Resume` | `id`, `userId`, `title`, `content` (extracted text), `fileName`, `fileSize`, `mimeType`, `pageCount`, timestamps | Many per user; indexes on `(userId, createdAt)` and `(userId, fileName)` |
| `JobDescription` | `id`, `userId`, `title`, `company`, `content`, timestamps | Many per user; index on `(userId, createdAt)` |
| `ResumeAnalysis` | `id`, `userId`, `type` (`RESUME_ANALYSIS`, `JOB_MATCH`, `RESUME_IMPROVEMENT`), `resumeId`, `jobDescriptionId`, `title`, `score`, `input` Json, `result` Json, `createdAt` | Belongs to `User`; optional `Resume` and `JobDescription`; indexes on `(userId, createdAt)`, `(userId, type)`, `resumeId`, `jobDescriptionId` |
| `InterviewSession` | `id`, `userId`, `role`, `level`, `focus`, `questionCount`, `status` (`IN_PROGRESS`, `COMPLETED`), `averageScore`, `finalSummary`, timestamps | Belongs to `User`; many answers; indexes on `(userId, createdAt)`, `(userId, status)` |
| `InterviewAnswer` | `id`, `sessionId`, `position`, `question`, `answer`, `score`, `evaluation` Json, `createdAt` | Belongs to `InterviewSession` (cascade); unique `(sessionId, position)`; index on `sessionId` |
| `CareerRoadmap` | `id`, `userId`, `title`, `targetRole`, `currentLevel`, `timelineWeeks`, `weeklyHours`, `input` Json, `result` Json, timestamps | Belongs to `User`; index on `(userId, createdAt)` |

Full source: `prisma/schema.prisma`, SQL: `prisma/migrations/`.

## Authentication and privacy

- Passwords are hashed with bcrypt (cost 12). Plain passwords are never stored or logged.
- The session is a signed JWT (HS256, 7 days) in the `hireready_session` cookie:
  `HttpOnly`, `SameSite=Lax`, `Secure` in production, `Path=/`.
- `proxy.ts` guards `/dashboard/*` and redirects to `/login?next=...`.
- Every API route calls `requireUser()` and returns `401 UNAUTHENTICATED` without a valid session.
- Every query includes the signed-in `userId`. Another user's result id returns `404 NOT_FOUND`.
- API responses never include `passwordHash`. `AUTH_SECRET` and `GEMINI_API_KEY` stay on the server.
- Signup rejects duplicate emails with `409 ACCOUNT_EXISTS`. Login and unknown emails return the same `401 INVALID_CREDENTIALS` message.

### Authentication test steps

1. Start the app (`npm run dev`) and open http://localhost:3000/dashboard in a private window. You should be sent to `/login?next=%2Fdashboard`.
2. Open `/signup`, create an account with a password of at least 8 characters that has a letter and a number. You should land on the dashboard and see your initials in the top bar.
3. Try to sign up again with the same email. You should see "An account with this email already exists".
4. Sign out with the top-bar button. Open `/dashboard` again. You should be sent back to `/login`.
5. Sign in with a wrong password. You should see "Email or password is incorrect." Sign in with the right password. You should reach the dashboard.
6. Run any AI tool (needs `GEMINI_API_KEY`) so the result is saved. Open **Results** and confirm the item is there.
7. Create a second account in another private window. Confirm **Results** is empty and that opening the first account's result URL (`/dashboard/results/<id>`) shows "Result not found".
8. In the browser developer tools (Network tab), open `/api/auth/me` and `/api/results`. Confirm the JSON has no `passwordHash`. Confirm the `hireready_session` cookie has `HttpOnly`.
9. In the terminal, call `curl -i http://localhost:3000/api/results` without a cookie. You should get `401 UNAUTHENTICATED`.

## Resume Analyzer (PDF and DOCX upload)

Workflow: `/dashboard/resume-analyzer` → `POST /api/resume/upload` → `POST /api/resume/analyze`.

### Upload rules

The upload route accepts a `.pdf` file with MIME type `application/pdf`, or a `.docx` file with MIME type `application/vnd.openxmlformats-officedocument.wordprocessingml.document`. The MIME type and the file extension must match. Both formats have a file size limit of 1 byte to 4 MB.

**PDF files**

| Check | Rule | Error |
| --- | --- | --- |
| MIME type and extension | must be `application/pdf` and end in `.pdf` | 415 `UNSUPPORTED_FILE_TYPE` |
| File signature | first 5 bytes must be `%PDF-` | 422 `INVALID_PDF` |
| Size | 1 byte to 4 MB | 413 `FILE_TOO_LARGE`, 422 `PDF_EMPTY` |
| Pages | 20 or fewer | 422 `PDF_TOO_MANY_PAGES` |
| Password | encrypted PDFs are refused | 422 `PDF_PASSWORD_PROTECTED` |
| Corrupt file | unreadable PDF | 422 `PDF_CORRUPTED` |
| Text | at least 150 characters of selectable text | 422 `PDF_NO_TEXT` (for example a scanned image PDF) |

**DOCX files**

| Check | Rule | Error |
| --- | --- | --- |
| MIME type and extension | must be `application/vnd.openxmlformats-officedocument.wordprocessingml.document` and end in `.docx` | 415 `UNSUPPORTED_FILE_TYPE` |
| File signature | ZIP signature; encrypted Office files are refused | 422 `INVALID_DOCX`, 422 `DOCX_ENCRYPTED` |
| Size | 1 byte to 4 MB | 413 `FILE_TOO_LARGE`, 422 `DOCX_EMPTY` |
| Archive entries | 512 entries or fewer | 422 `DOCX_TOO_MANY_ENTRIES` |
| Decompressed size | 50 MB or less in total | 413 `DOCX_TOO_LARGE_UNCOMPRESSED` |
| Main document | `word/document.xml` is required | 422 `DOCX_MISSING_DOCUMENT` |
| Corrupt file | unreadable or damaged DOCX | 422 `DOCX_CORRUPTED` |
| Text | at least 150 characters of text | 422 `DOCX_NO_TEXT` |

`unpdf` (PDF.js) extracts the PDF text layer on the server. `yauzl` checks the DOCX archive before `mammoth` extracts the DOCX text. No OCR is used. Scanned image PDFs still return `PDF_NO_TEXT`. Only the file name, size, MIME type, page count and extracted text are saved in `Resume`. DOCX uploads save a page count of `0`, and the UI hides the page label for them. The original PDF or DOCX bytes are not saved.

### API

- `POST /api/resume/upload` — multipart form data with a field named `file`. Needs a signed-in user. Returns `{ resumeId, title, fileName, fileSize, pageCount, extractedChars }` with status 201.
- `POST /api/resume/analyze` — JSON `{ resumeId, targetRole? }` for an uploaded PDF or DOCX resume, or `{ resumeText, targetRole? }` for pasted text. Needs a signed-in user.
  - `resumeId` must belong to the signed-in user. Otherwise the route returns 404 `RESUME_NOT_FOUND`.
  - **Duplicate requests:** if this resume already has a `RESUME_ANALYSIS` row, the route returns the saved result with `duplicate: true` and does not call Gemini again. Two requests at the same time for the same resume get 409 `ANALYSIS_IN_PROGRESS`. The four AI generation routes use the PostgreSQL `OperationLock` table for cross-instance protection; the in-memory lock is not a distributed guarantee. Lock storage failures fail closed with 503 `LOCK_UNAVAILABLE`. The configured AI timeout must leave a 30-second lock buffer inside the 300-second Vercel Hobby maximum, so supported AI timeouts are 270 seconds or less.
  - The AI output is validated with Zod (`aiResumeAnalysisSchema`). The final result is validated again with `resumeAnalysisResultSchema` before it is saved in `ResumeAnalysis.result`.
  - Resume text is untrusted data. It is wrapped in `<resume>` tags, boundary tags are removed from the text, and the system prompt tells Gemini to ignore instructions found in the resume.
  - Gemini errors map to 503 `AI_NOT_CONFIGURED`, 429 `AI_RATE_LIMITED` (rate limit) or 502 `AI_UPSTREAM_ERROR` / `AI_INVALID_OUTPUT`.

### ATS compatibility score (heuristic v1)

The ATS score is computed on the server by `src/lib/resume/ats-score.ts`. It is a transparent HireReady checklist, **not** the score of any company's proprietary ATS. The AI does not set this score. The UI shows every line with points earned and the evidence found.

| Criterion | Max | How points are earned |
| --- | --- | --- |
| Contact details | 10 | email 4, phone 3, portfolio/LinkedIn link 3 |
| Standard sections | 20 | summary heading 3, experience 5, education 4, skills 4, projects 4 |
| Layout and readability | 15 | 150–1,000 words 5, at least 60% of lines are 120 characters or fewer 5, at least 65% readable characters 5 |
| Dates and chronology | 10 | two or more year mentions 5, one date range or "Present" 5 |
| Quantified impact | 15 | 3 or more lines with numbers or metrics 15; 1–2 lines 8; none 0 |
| Skills and keywords | 20 | technical skills: 8+ → 10, 4–7 → 7, 1–3 → 4; keyword gaps: 0–3 → 10, 4–7 → 6, 8+ → 3 |
| Content completeness | 10 | professional summary 2, work experience 3, education 3, projects 2 |

`overallScore` is a separate AI estimate of general quality. The UI labels both scores and shows a disclaimer.

### Resume Analyzer test steps

1. Set `GEMINI_API_KEY` in `.env`, then run `npm run dev`.
2. Sign in and open `/dashboard/resume-analyzer`.
3. Drop a text-based PDF or DOCX resume on the upload area, or click it to browse. Wrong file types and files over 4 MB are rejected before upload.
4. Optional: add a target role, then click **Upload & analyze**. The progress bar shows the upload. A loading panel shows while Gemini runs.
5. Check the result: ATS estimate with the criteria breakdown, candidate summary, skills, strengths, weaknesses, formatting and content suggestions, education, work experience and projects.
6. Open **Results** and open the saved item. It shows the same view.
7. Click **Upload & analyze** again with the same PDF or DOCX. The saved analysis returns and Gemini is not called again.
8. Try an invalid file: a `.txt` renamed to `.pdf`, an empty file, a damaged PDF, a scanned image PDF, or a damaged DOCX. Each one shows a clear error message and a retry hint. No analysis is saved.
9. Try an anonymous upload (`curl -X POST http://localhost:3000/api/resume/upload`). It returns 401 `UNAUTHENTICATED`.

Command-line check of the upload route (replace the cookie and file path):

```bash
curl -i -b cookies.txt -X POST http://localhost:3000/api/resume/upload \
  -F "file=@sample-resume.pdf;type=application/pdf"
```

## Job Matcher

Workflow: `/dashboard/job-matcher` → `GET /api/resumes` → `POST /api/jobs/match`.

### User flow

1. Pick one of your uploaded resumes from the list.
2. Paste a job description (80 to 15,000 characters).
3. Optional: enter the job title and company name. They are used in the saved result title.
4. Click **Analyze Match**.
5. Read the match percentage, skill gap chart, matched and missing skills, relevant experience, relevant projects and job-specific recommendations.

### API

- `GET /api/resumes` — list the signed-in user's uploaded PDF and DOCX resumes, newest first. Returns `401 UNAUTHENTICATED` without a session. The list contains only the user's own resumes.
- `POST /api/jobs/match` — needs a signed-in user. JSON body:
  - `resumeId` (an uploaded PDF or DOCX resume) **or** `resumeText` (pasted text, at least 150 characters), not both.
  - `jobDescription` (required, 80 to 15,000 characters).
  - `jobTitle` and `company` (optional, up to 120 characters each).
  - Errors: `422 VALIDATION_ERROR` with field errors; `404 RESUME_NOT_FOUND` when the resume is missing or belongs to another user; `409 ANALYSIS_IN_PROGRESS` when the same match is already running; `503 AI_NOT_CONFIGURED` when `GEMINI_API_KEY` is missing; `429 AI_RATE_LIMITED` for Gemini rate limits; `502` for other Gemini failures.
  - Saved data: one `JobDescription` row (title, company, text) and one `ResumeAnalysis` row with `type = JOB_MATCH`, `score = matchPercentage`, and the full validated result. An uploaded resume is linked with `resumeId`; pasted text creates a new `Resume` row.
  - The job description and resume text are treated as untrusted data. Boundary tags are removed, and the prompt tells Gemini to ignore instructions in the documents.

### Scoring (deterministic skills + AI relevance)

The AI returns: required skills, preferred skills, relevant roles and projects, a semantic relevance score (0–100), a short summary and recommendations. It does **not** return matched or missing skills.

The server then runs fixed rules in `src/lib/jobs/skill-matcher.ts` and `src/lib/jobs/scoring.ts`:

| Step | Rule |
| --- | --- |
| Skills come from the job | Each AI skill is kept only if its name (or a known alias such as `JS` → `JavaScript`, `Postgres` → `PostgreSQL`, `K8s` → `Kubernetes`) appears in the job description text. Invented skills are removed. |
| Skills come from the resume | A kept skill is matched only if its name or a known alias appears as a whole term in the resume text. A missing skill can never become matched. |
| Aliases and boundaries | Aliases cover common short names and versions (for example `React` / `React.js`, `Node.js` / `NodeJS`, `Tailwind CSS` / `TailwindCSS`, `C++` / `cpp`). Whole-term checks stop false matches: `Java` does not match `JavaScript`, `SQL` does not match `PostgreSQL`, `C` does not match `C++`, and `JS` does not match `.js` in `Node.js`. |
| Skill coverage | Weighted matched skills ÷ weighted job skills × 100. Required skills have weight 2; preferred skills have weight 1. Duplicate skills are removed; a skill in both lists stays required only. |
| Match percentage | `round(0.7 × skillCoverage + 0.3 × semanticRelevance)`. If the job description has no verified skills, the AI relevance score is used as the match percentage. |
| Experience and projects | AI-listed roles are kept only when the role title and company (when given) appear in the resume text. AI-listed projects are kept only when the project name appears in the resume text. |

Limits: up to 25 required skills, 20 preferred skills, 5 relevant roles and 5 relevant projects. The result is validated with Zod (`jobMatchResultSchema`) before it is saved or returned. The UI explains both score parts and shows the formula, in simple words for students and freshers.

### Job Matcher test steps

1. Set `GEMINI_API_KEY` in `.env`, run `npm run dev`, and sign in.
2. Upload one or two PDF or DOCX resumes in **Resume Analyzer** first (for example a frontend resume and a data analyst resume).
3. Open `/dashboard/job-matcher`. The resume list loads from your uploaded resumes.
4. Select the frontend resume, paste a frontend job description, add the job title and company, and click **Analyze Match**. Check that the match percentage, skill gap chart, matched skills and missing skills agree with the resume text.
5. Run the same resume with a data analyst job description. The matched skills should drop and the missing skills should change.
6. Run the data analyst resume with the data analyst job description. Compare the results.
7. Open **Results** and open the saved job match. It shows the same view.
8. Try invalid input: a job description under 80 characters, no resume selected, or an unknown resume id. You should see clear validation messages or `404 RESUME_NOT_FOUND`.
9. Sign in as a second user. Your resume list should be empty, and using the first user's resume id should return `404`.

Command-line check (replace the cookie, resume id and job description):

```bash
curl -i -b cookies.txt http://localhost:3000/api/resumes

curl -i -b cookies.txt -X POST http://localhost:3000/api/jobs/match \
  -H "Content-Type: application/json" \
  -d '{"resumeId":"<id>","jobTitle":"Frontend Developer","company":"Acme","jobDescription":"...full job description..."}'
```

## Resume Improver

Workflow: `/dashboard/resume-improver` -> `POST /api/resume/improve` (and `POST /api/resume/improve/accept` for accepted changes).

### User flow

1. Pick one of your uploaded resumes (or paste resume text through the API).
2. Choose a writing style: Impactful, Concise or ATS friendly.
3. Optional: enter a target role and paste a target job description to tailor the wording.
4. Click **Improve resume**.
5. Read the summary, before/after suggestions, stronger action verbs and extra tips.
6. Edit any after-text, then **Accept**, **Reject** or **Regenerate** each suggestion.
7. Copy improved text with the **Copy** button. Accepted changes are saved separately.

### API

- `POST /api/resume/improve` - needs a signed-in user. JSON body:
  - `resumeId` (an uploaded PDF or DOCX resume) **or** `resumeText` (pasted text, at least 150 characters), not both.
  - `tone` (optional, default `impactful`: `impactful`, `concise`, `ats_friendly`).
  - `targetRole` (optional, up to 120 characters).
  - `jobDescription` (optional, up to 15,000 characters).
  - `regenerate` (optional) - `{ section, original, previous }` asks for one new wording for a single suggestion.
  - Errors: `422 VALIDATION_ERROR` with field errors; `404 RESUME_NOT_FOUND` when the resume is missing or belongs to another user; `409 ANALYSIS_IN_PROGRESS` when the same request is already running; `503 AI_NOT_CONFIGURED` when `GEMINI_API_KEY` is missing; `429 AI_RATE_LIMITED` for Gemini rate limits; `502` for other Gemini failures; `422 ORIGINAL_TEXT_NOT_FOUND` when a regenerate request refers to text that is not in the resume.
  - Saved data: one `ResumeAnalysis` row with `type = RESUME_IMPROVEMENT`, the full validated result, and request metadata. An uploaded resume is linked with `resumeId`; pasted text creates a new `Resume` row. The original resume text is never changed.
- `POST /api/resume/improve/accept` - needs a signed-in user. JSON body `{ analysisId, section, originalText, improvedText }`.
  - `analysisId` must belong to the signed-in user and have `type = RESUME_IMPROVEMENT`.
  - `originalText` must appear in the linked resume. Otherwise the route returns `422 ORIGINAL_TEXT_NOT_FOUND`.
  - Accepted changes are stored in `AcceptedResumeChange`. The original `Resume.content` is not changed.
  - Repeated accepts for the same suggestion update the saved improved text instead of creating a duplicate row.

### Factual safety (no invented facts)

The AI is told not to invent experience, skills, degrees, certifications or metrics. The server then checks every suggestion in `src/lib/resume/improvement-guards.ts` before it is saved or shown:

| Check | Rule |
| --- | --- |
| Original exists | The `original` text must appear in the resume text. Suggestions that do not match are removed. |
| Real change | The `improved` text must differ from the `original`. |
| No new numbers | Every number in `improved` must already appear in `original`. Added percentages or metrics are removed. |
| No new skills | Known technical skills that appear in `improved` but not in `original` are removed. |
| No new credentials | Degree or certification words added to `improved` that are not in `original` are removed. |
| Length | The rewrite may not grow far beyond the original. |
| Action verbs | A weak phrase is kept only when it appears in the resume text. |

The result is validated with Zod (`resumeImprovementResultSchema`) before it is saved or returned. Each suggestion carries tags such as `grammar`, `action_verbs`, `clarity`, `professional_tone` and `job_customization`. The UI labels every after-text as AI-generated.

### Resume Improver test steps

1. Set `GEMINI_API_KEY` in `.env`, run `npm run dev`, and sign in.
2. Upload a PDF or DOCX resume in **Resume Analyzer** first.
3. Open `/dashboard/resume-improver`. The resume list loads from your uploaded resumes.
4. Select a resume, choose a writing style, add a target role and job description, and click **Improve resume**.
5. Check the before/after cards, the stronger action verbs and the extra tips.
6. Edit an after-text, then click **Accept**. The change is saved and the original resume is not changed.
7. Click **Reject** to dismiss a suggestion, or **Regenerate** to get new wording.
8. Copy improved text with **Copy** or **Copy accepted changes**.
9. Open **Results** and open the saved item. It shows the same view.
10. Try invalid input: no resume selected, a job description under 80 characters, or an unknown resume id. You should see clear validation messages or `404 RESUME_NOT_FOUND`.
11. Sign in as a second user. Your resume list should be empty, and using the first user's resume id should return `404`.

Command-line check (replace the cookie and resume id):

```bash
curl -i -b cookies.txt http://localhost:3000/api/resumes

curl -i -b cookies.txt -X POST http://localhost:3000/api/resume/improve   -H "Content-Type: application/json"   -d '{"resumeId":"<id>","tone":"impactful","targetRole":"Data Analyst"}'

curl -i -b cookies.txt -X POST http://localhost:3000/api/resume/improve/accept   -H "Content-Type: application/json"   -d '{"analysisId":"<id>","section":"experience","originalText":"...","improvedText":"..."}'
```

## AI Mock Interview

Workflow: `/dashboard/mock-interview` -> `POST /api/interview/start` -> `POST /api/interview/answer` -> `POST /api/interview/finish`.

### User flow

1. Select an uploaded resume (or paste resume text).
2. Optional: paste a job description, job title and company.
3. Choose interview type (Technical, HR, Project-based, Mixed) and difficulty (Easy, Medium, Hard).
4. Click **Start interview**. The AI asks one question at a time.
5. Type your answer and click **Submit answer**. You get a score, correct points, missing concepts, mistakes, improvement advice and a suggested answer.
6. Continue until the last question, then the final report is generated.

### API

- `POST /api/interview/start` - needs a signed-in user. JSON body: `resumeId` or `resumeText`, optional `jobDescription`, `jobTitle`, `company`, `role`, `interviewType`, `difficulty`, `questionCount`. Returns `{ question, sessionId, totalQuestions }`.
- `POST /api/interview/answer` - needs a signed-in user. JSON body `{ sessionId, answer }`. Returns `{ evaluation, nextQuestion, finalSummary, isLast }`.
- `POST /api/interview/finish` - needs a signed-in user. JSON body `{ sessionId }`. Returns `{ result, saved }`.
- Errors: `401 UNAUTHENTICATED`, `404 RESUME_NOT_FOUND` / `INTERVIEW_SESSION_NOT_FOUND`, `422 VALIDATION_ERROR`, `409 ANALYSIS_IN_PROGRESS`, `503 AI_NOT_CONFIGURED`.

### Scoring

Each answer is scored 0 to 100 using: technical correctness 40%, explanation 25%, relevance 20%, communication 15%. The final report includes overall score, topic-wise performance, strengths, weaknesses and recommended preparation topics. Interview state is kept on the server. Suggested answers are only returned after the candidate answers.

## Design rules used in this foundation

- **No fake AI results.** If `GEMINI_API_KEY` is missing, AI routes return HTTP 503 with `AI_NOT_CONFIGURED`. The UI shows a real error state with a retry button. Nothing is generated on the client.
- **Structured AI output.** Every Gemini response is parsed and validated with Zod before it is stored or shown.
- **Secrets stay on the server.** `GEMINI_API_KEY`, `DATABASE_URL` and `AUTH_SECRET` are read only on the server. Only the client-safe API routes reach the browser.
- **Validation on every route.** All POST/PUT bodies are parsed with Zod. Invalid input returns HTTP 422 with field errors.
- **AI logic is separate from UI.** Prompts and Gemini calls live in `src/lib/ai`. Components call the API routes only.
- **Honest states.** Every data view has loading, error and empty states. If the database is not configured, results are still shown but marked "not saved".
- **No dead buttons.** Every button submits, navigates, resets, or opens a dialog.

## What is not included yet

- Skill matching uses a fixed alias list and whole-term text checks. A synonym that is not in the list can be reported as missing.
- OCR for scanned PDFs (they return `PDF_NO_TEXT`)
- PDF password removal (encrypted PDFs return `PDF_PASSWORD_PROTECTED`)
- DOCX password removal (encrypted DOCX files return `DOCX_ENCRYPTED`)
- File storage: only upload metadata and extracted text are saved, not the original PDF or DOCX
- Reminder and update emails (email delivery exists only for account verification and password reset, and it needs `EMAIL_*` to be configured; production currently reports `emailConfigured: false`)
- Server-side pagination for results (the list is capped by `limit`, max 50)
- Fully automated end-to-end coverage in all browsers: Node tests and Playwright specs exist, but the full suite was not re-run in the Phase 9.5.4 audit
