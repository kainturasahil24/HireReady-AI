# Free Hosting Readiness

Phase 8.9 preparation and audit for HireReady AI.

This document is preparation only. No hosting account, database, deployment, payment, commit or push was created or performed while writing it.

Date checked: December 20, 2026.

## 1. Recommended hosting architecture

- Frontend and Next.js application: Vercel Hobby, only if the use is personal or non-commercial.
- Database: Neon Free PostgreSQL.
- Email: optional Resend Free, only if a verified sender domain is available.
- AI provider: existing Gemini integration, configured with GEMINI_API_KEY.

Mandatory budget target: 0/month in hosting subscription fees.

Important: Vercel Hobby is not allowed for commercial use. If HireReady AI is used for financial gain by anyone involved in the project, use Vercel Pro (20 USD/month per seat) or another host that allows business use.

## 2. Vercel compatibility findings

### Ready

- Next.js 16.5.2 with App Router is supported on Vercel.
- `proxy.ts` uses `jose` and `NextResponse` only. It can run on the Vercel routing layer.
- Build command is `next build` and start command is `next start`. Vercel detects these.
- No local filesystem persistence is used by the application. Uploads are parsed in memory and only metadata and extracted text are saved.
- No persistent background process is required.
- Upload limit is 4 MB. The Vercel default request body limit is 4.5 MB. The limit fits.
- Gemini timeout is configurable. The operation lock requires the Gemini timeout plus 30 seconds to fit in the 300 second Vercel Hobby maximum. Supported Gemini timeouts are 270 seconds or less.
- Prisma 7.10.1 uses `@prisma/adapter-pg`. This is supported with a pooled PostgreSQL connection.
- Security headers are configured in `next.config.ts`. HSTS and CSP are production only.
- Cookies use `HttpOnly`, `SameSite=Lax`, `Secure` in production, and `Path=/`.
- CSRF and origin checks are implemented in `src/lib/server/csrf.ts`.
- Rate limiting uses PostgreSQL and is shared across instances.
- OperationLock uses PostgreSQL rows and PostgreSQL time. It is safe across serverless instances.
- Health endpoint returns only safe booleans and the model name.

### Ready after configuration

- Set `TRUST_PROXY=1` on Vercel. The application runs behind the Vercel proxy. Client IP and CSRF origin handling need this setting.
- Set all required environment variables in the Vercel project.
- Use the Neon pooled connection for `DATABASE_URL`.
- Use the Neon direct connection for `MIGRATION_DATABASE_URL`.
- Keep `GEMINI_TIMEOUT_MS` at 270000 or less when the operation lock is used.

### Requires code changes

- None identified for safe hosting preparation.

### Known limitations

- The in-memory analysis lock in `src/lib/server/analysis-lock.ts` is per process only. It does not coordinate across Vercel instances. Database checks remain the durable guard.
- The cached email provider and Prisma client are per process. This is acceptable.
- Fluid compute and the 20 MiB request body opt-in are Pro and Enterprise features. Hobby keeps the 4.5 MB limit.
- Vercel can pause a Hobby team that exceeds included usage. Hobby cannot buy extra usage.
- AI features depend on Gemini availability and quotas. Without `GEMINI_API_KEY`, AI routes return 503 `AI_NOT_CONFIGURED`.
- The default model is now `gemini-3.5-flash-lite`. The previous default, `gemini-2.5-flash`, is deprecated and unavailable to new projects. Requests to `gemini-2.5-flash` route to `gemini-3.5-flash-lite` at the replacement rates. Users who override `GEMINI_MODEL` should verify model availability in Google AI Studio.

## 3. Neon compatibility findings

### Ready

- Neon Free is a PostgreSQL service with no time limit and no credit card required.
- The application uses PostgreSQL through Prisma 7 and `@prisma/adapter-pg`.
- Runtime connections should use the pooled Neon URL. Migrations should use the direct Neon URL.
- SSL is required. Neon connection strings include `sslmode=require`.
- The schema includes OperationLock and AcceptedResumeChange uniqueness.
- Role separation is supported by the existing migration setup.

### Free plan limits

- 100 projects per account.
- 10 branches per project.
- 100 CU-hours per project per month.
- Autoscaling up to 2 CU, about 8 GB RAM.
- Scale to zero after 5 minutes of inactivity. This cannot be disabled on Free.
- 1 GB storage per project, 20 GB total across all projects.
- 5 GB public network transfer per project per month.
- 6 hour instant restore history, capped at 1 GB of change history.
- 1 manual snapshot per project.
- Up to 60,000 managed auth users per project.
- 1 day monitoring history.

### Compatibility notes

- Cold starts happen after 5 minutes of inactivity. The first request after idle may take longer.
- Direct connections are limited by compute size. A 0.25 CU compute allows about 112 direct connections. Use the pooled URL for the application.
- Writes fail when storage reaches 1 GB. Plan data cleanup or upgrade before that point.
- Compute suspends when monthly CU-hours or network transfer are exhausted. It resumes in the next billing cycle.
- Instant restore gives 6 hours of point-in-time recovery. For longer recovery, take `pg_dump` backups and store them outside Neon.

## 4. Exact environment variable checklist

### Required in production

| Variable | Required | Purpose | Safe example | Timing |
| --- | --- | --- | --- | --- |
| `DATABASE_URL` | Yes | Runtime pooled PostgreSQL connection | `postgresql://user:password@ep-example-pooler.region.aws.neon.tech/dbname?sslmode=require&channel_binding=require` | Runtime |
| `MIGRATION_DATABASE_URL` | Yes | Direct PostgreSQL connection for migrations | `postgresql://user:password@ep-example.region.aws.neon.tech/dbname?sslmode=require&channel_binding=require` | Migration |
| `AUTH_SECRET` | Yes | Signs session JWTs. At least 32 characters and strong | `replace-with-32-plus-random-characters` | Runtime |
| `APP_URL` | Yes | Public HTTPS origin for email links | `https://app.example.com` | Runtime |

### Optional application configuration

| Variable | Required | Purpose | Safe example | Timing |
| --- | --- | --- | --- | --- |
| `GEMINI_API_KEY` | No | Enables AI features | `replace-with-gemini-api-key` | Runtime |
| `GEMINI_MODEL` | No | Overrides Gemini model. Default `gemini-3.5-flash-lite` | `gemini-3.5-flash-lite` | Runtime |
| `GEMINI_TIMEOUT_MS` | No | Gemini request timeout. Default 60000, max 600000 | `60000` | Runtime |
| `OPERATION_LOCK_LEASE_MS` | No | Operation lock lease. Default 90000, range 1000 to 300000 | `90000` | Runtime |
| `OCR_ENABLED` | No | Enables OCR. Default false | `false` | Runtime |
| `OCR_TIMEOUT_MS` | No | OCR timeout. Default 45000 | `45000` | Runtime |
| `OCR_MAX_OUTPUT_CHARS` | No | OCR output limit. Default 50000 | `50000` | Runtime |
| `EMAIL_PROVIDER` | No | Email provider. Supported value: `resend` | `resend` | Runtime |
| `EMAIL_API_KEY` | No | Resend API key. Required when email is configured | `replace-with-resend-api-key` | Runtime |
| `EMAIL_FROM` | No | Verified sender address. Required when email is configured | `noreply@example.com` | Runtime |
| `TRUST_PROXY` | No | Trust forwarded headers. Set `1` on Vercel | `1` | Runtime |
| `NODE_ENV` | Platform | Set to `production` by the platform | `production` | Build and runtime |

### Optional rate limit overrides

All are optional positive integers. Defaults are used when unset.

- `RATE_LIMIT_LOGIN_IP_MAX`
- `RATE_LIMIT_LOGIN_IP_WINDOW_SECONDS`
- `RATE_LIMIT_LOGIN_EMAIL_MAX`
- `RATE_LIMIT_LOGIN_EMAIL_WINDOW_SECONDS`
- `RATE_LIMIT_SIGNUP_IP_MAX`
- `RATE_LIMIT_SIGNUP_IP_WINDOW_SECONDS`
- `RATE_LIMIT_AI_HEAVY_USER_MAX`
- `RATE_LIMIT_AI_HEAVY_USER_WINDOW_SECONDS`
- `RATE_LIMIT_AI_HEAVY_IP_MAX`
- `RATE_LIMIT_AI_HEAVY_IP_WINDOW_SECONDS`
- `RATE_LIMIT_AI_MEDIUM_USER_MAX`
- `RATE_LIMIT_AI_MEDIUM_USER_WINDOW_SECONDS`
- `RATE_LIMIT_AI_MEDIUM_IP_MAX`
- `RATE_LIMIT_AI_MEDIUM_IP_WINDOW_SECONDS`
- `RATE_LIMIT_UPLOAD_USER_MAX`
- `RATE_LIMIT_UPLOAD_IP_MAX`
- `RATE_LIMIT_UPLOAD_USER_WINDOW_SECONDS`
- `RATE_LIMIT_UPLOAD_IP_WINDOW_SECONDS`
- `RATE_LIMIT_WRITE_USER_MAX`
- `RATE_LIMIT_WRITE_IP_MAX`
- `RATE_LIMIT_WRITE_USER_WINDOW_SECONDS`
- `RATE_LIMIT_WRITE_IP_WINDOW_SECONDS`
- `RATE_LIMIT_FORGOT_PASSWORD_IP_MAX`
- `RATE_LIMIT_FORGOT_PASSWORD_IP_WINDOW_SECONDS`
- `RATE_LIMIT_RESET_PASSWORD_IP_MAX`
- `RATE_LIMIT_RESET_PASSWORD_IP_WINDOW_SECONDS`
- `RATE_LIMIT_VERIFY_EMAIL_IP_MAX`
- `RATE_LIMIT_VERIFY_EMAIL_IP_WINDOW_SECONDS`
- `RATE_LIMIT_RESEND_VERIFICATION_IP_MAX`
- `RATE_LIMIT_RESEND_VERIFICATION_IP_WINDOW_SECONDS`
- `RATE_LIMIT_RESEND_VERIFICATION_USER_MAX`
- `RATE_LIMIT_RESEND_VERIFICATION_USER_WINDOW_SECONDS`

### Optional backup settings

These are used by `scripts/backup-db.ps1` on Windows only. They are not needed on Vercel or Neon.

- `BACKUP_DIR`
- `BACKUP_RETENTION_DAYS`
- `PG_BIN`

### Secret exposure check

- No secret is exposed through `NEXT_PUBLIC_` variables. The codebase has no `NEXT_PUBLIC_` usage.
- `GEMINI_API_KEY`, `DATABASE_URL`, `MIGRATION_DATABASE_URL`, `AUTH_SECRET`, and `EMAIL_API_KEY` are server only.
- The health endpoint returns only `aiConfigured`, `databaseConfigured`, `emailConfigured`, and `model`.
- Safe logging excludes messages, stacks, bodies, headers, cookies, tokens, passwords, resume text, prompts, and provider output.

## 5. Safe first-time database provisioning sequence

1. Create a Neon project and database in the Neon console. Do not print or commit the connection strings.
2. Copy the pooled connection string. It has `-pooler` in the hostname. Set it as `DATABASE_URL`.
3. Copy the direct connection string. It has no `-pooler` in the hostname. Set it as `MIGRATION_DATABASE_URL`.
4. Append `?sslmode=require&channel_binding=require` if it is not already present.
5. Optional: create a migration role and a runtime role. Use `hr_migration` to own schema and run migrations. Use `hr_runtime` for application queries. Grant `CONNECT`, `USAGE`, and DML only to `hr_runtime`.
6. Run `npm run db:deploy`. This applies all 11 migrations through `MIGRATION_DATABASE_URL`.
7. Run `npm run db:migrate:status`. It must report 11 migrations and an up-to-date schema.
8. Verify these objects exist:
   - `public."OperationLock"`
   - `public."AcceptedResumeChange"` with unique index `AcceptedResumeChange_userId_identityHash_key`
9. Set the remaining environment variables in Vercel.
10. Deploy the application through the Vercel Git integration.

Do not run `prisma migrate reset`, `prisma migrate dev`, or destructive SQL against the production database.

## 6. Production migration procedure

- Check migration status before deployment: `npm run db:migrate:status`.
- Apply migrations during deployment: `npm run db:deploy`.
- Never use `npm run db:migrate` in production. That command is for development.
- Take a backup before applying migrations.
- Use the direct connection for migrations and `pg_dump`.
- Run migrations from a trusted environment with the migration role.
- Verify status after deployment.

### Migration safety findings

- All 11 migrations apply cleanly to a fresh database. The first migration creates the legacy `Analysis` table. The second migration drops it. This is safe on a fresh database.
- The migration `20261216120000_auth_and_domain_models` drops the legacy `Analysis` table and `AnalysisType` enum. If applied to a database that contains old `Analysis` data, that data is destroyed. Check for legacy data before applying it to an existing database.
- The migration `20261220120000_accepted_resume_change_identity` adds `identityHash` as required and creates a unique index. It assumes that `AcceptedResumeChange` has no rows, or that rows are backfilled with the application identity hash before the not-null constraint is applied. The isolated test database had zero rows at migration time.
- OperationLock and AcceptedResumeChange uniqueness are both present in the current schema.

## 7. Security and operational checklist

### Must change for production

- Set `NODE_ENV=production`.
- Set `DATABASE_URL` to the Neon pooled URL.
- Set `MIGRATION_DATABASE_URL` to the Neon direct URL.
- Set a strong `AUTH_SECRET`.
- Set `APP_URL` to the public HTTPS origin.
- Set `TRUST_PROXY=1` on Vercel.
- Configure email variables only if a verified Resend domain is available.
- Set `GEMINI_MODEL` if the default model is not available to the project.

### Must remain unchanged

- Do not weaken CSRF checks.
- Do not disable rate limiting.
- Do not expose secrets through `NEXT_PUBLIC_` variables.
- Do not store uploaded files on the local filesystem.
- Do not remove the operation lock.
- Do not use the in-memory rate limit store in production.
- Do not raise Gemini timeout above the supported lock limit without changing the lock code.

### Operational checks

- OperationLock lease duration and fencing remain safe across instances because all checks use PostgreSQL rows and `FOR UPDATE`.
- Account deletion is transactional and clears the session cookie.
- Health endpoint does not expose secrets or user data.
- Backups should use `pg_dump` and restore into a separate database only.

## 8. Free-tier quotas and cost risks

### Vercel Hobby

- Free plan: 0 USD per month.
- Eligibility: personal or non-commercial use only. Commercial use requires Pro or Enterprise.
- Function duration: 300 seconds maximum.
- Function memory: 2 GB maximum.
- Request body: 4.5 MB default. 20 MiB opt-in is Pro and Enterprise only.
- Included usage: 100 GB fast data transfer, 10 GB fast origin transfer, 1,000,000 function invocations, 4 CPU-hours, 360 GB-hours provisioned memory, 5,000 image transformations.
- Hobby teams are paused when included usage is exceeded. Hobby cannot purchase extra usage.
- Payment method: not required for Hobby. Verify during signup.

Sources: Vercel Terms of Service section 4 (https://vercel.com/legal/terms), Hobby plan (https://vercel.com/docs/plans/hobby), limits (https://vercel.com/docs/limits), pricing (https://vercel.com/pricing), fair use guidelines (https://vercel.com/docs/limits/fair-use-guidelines). Checked December 20, 2026.

### Neon Free

- Free plan: 0 USD per month.
- No credit card required.
- 100 projects, 10 branches per project.
- 100 CU-hours per project per month.
- Scale to zero after 5 minutes.
- 1 GB storage per project, 20 GB total.
- 5 GB egress per project per month.
- 6 hour instant restore, capped at 1 GB change history.
- 1 manual snapshot.
- When CU-hours or egress are exhausted, compute suspends until the next cycle. When storage is full, writes fail.

Sources: Neon plans (https://neon.com/docs/introduction/plans), Free plan limits FAQ (https://neon.com/faqs/free-plan-limits-and-quotas), Neon Prisma guide (https://neon.com/docs/guides/prisma), connection pooling (https://neon.com/docs/connect/connection-pooling). Checked December 20, 2026.

### Resend Free

- Free plan: 0 USD per month.
- 100 emails per day, 3,000 emails per month.
- Up to 3 verified domains.
- Up to 3 inboxes.
- No overage on Free. Sends fail with 429 when quota is reached.
- Sending to recipients other than yourself requires a verified domain.
- Payment method requirement: not stated in the checked documentation. Verify during signup.

Sources: Resend pricing (https://resend.com/pricing), account quotas and limits (https://resend.com/docs/knowledge-base/account-quotas-and-limits). Checked December 20, 2026.

### Gemini

- Free tier is available for some models and has project-level rate limits.
- Free tier requests may be used to improve Google products.
- Only paid services avoid prompt logging and data use for product improvement.
- EEA, Switzerland, and UK require paid services for API clients available to users.
- Free tier quotas vary by model and project. View active limits in Google AI Studio.
- Gemini 2.5 Flash access is limited to users who have actively used it. New projects should consider a current model.
- Exceeding free limits returns rate limit errors. Paid usage requires a billing account and can incur charges.

Sources: Gemini API pricing (https://ai.google.dev/gemini-api/docs/pricing), rate limits (https://ai.google.dev/gemini-api/docs/rate-limits), additional terms (https://ai.google.dev/gemini-api/terms), deprecations (https://ai.google.dev/gemini-api/docs/deprecations), what is new in Gemini 3.5 (https://ai.google.dev/gemini-api/docs/whats-new-gemini-3.5). Checked December 20, 2026.

## 9. Known blockers and required fixes

1. Vercel Hobby eligibility is unverified for this project's intended use. If the project is commercial, Hobby is not allowed.
2. If you override `GEMINI_MODEL`, verify that the model is available to your project. The default is now `gemini-3.5-flash-lite`.
3. Node.js is pinned to 26.x through `.nvmrc` and `package.json` engines. Vercel supports Node.js 26.x and new projects default to it.
4. The legacy `Analysis` migration can destroy old data if applied to an existing database.
5. The identity migration assumes zero existing AcceptedResumeChange rows unless backfilled.
6. Neon Free has 1 GB storage and 100 CU-hours per month. Monitor usage.
7. Resend Free requires a verified domain to send to arbitrary recipients.

## 10. Step-by-step future deployment plan

1. Decide whether the use is personal or non-commercial. If not, choose Vercel Pro or another host.
2. Create the Neon project and database.
3. Set `DATABASE_URL` and `MIGRATION_DATABASE_URL`.
4. Run `npm run db:deploy`.
5. Run `npm run db:migrate:status`.
6. Create the Vercel project and connect the Git repository.
7. Set all required environment variables in Vercel.
8. Set `TRUST_PROXY=1`.
9. Set `GEMINI_MODEL` if needed.
10. Configure Resend only if a verified domain is available.
11. Deploy.
12. Run smoke tests for login, upload, analysis, and health.
13. Set up backups with `pg_dump`.

## Summary

- Ready: Next.js and Vercel compatibility, Prisma and Neon compatibility, OperationLock cross-instance safety, security headers, cookies, CSRF.
- Ready after configuration: environment variables, Neon connections, proxy trust, optional email.
- Requires code changes: none for safe preparation. Optional improvements: Node version pin.
- Blocked or unverified: Vercel Hobby commercial eligibility, default Gemini model availability, Resend payment method requirement.

## 11. Migration safety: fresh versus existing databases

### Fresh Neon database
- A new, empty Neon database does not contain `AcceptedResumeChange` rows. Therefore, no `identityHash` backfill is needed before applying the identity migration.
- The full migration history must still be applied in order with `npm run db:deploy`.
- The legacy `Analysis` table migration must be reviewed against the actual migration history before deployment, even for a fresh database.

### Existing database
- An existing database may contain `AcceptedResumeChange` rows. Those rows require a deterministic `identityHash` backfill before the `NOT NULL` constraint and unique index can be applied.
- Do not invent or run an unreviewed backfill script. Stop migration deployment until the backfill plan is reviewed and tested.
- The legacy `Analysis` table/type migration can destroy existing data. Review it before deployment.
- If the backfill cannot be completed safely, do not apply the identity migration to that database.
