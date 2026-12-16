# Technical Architecture – HireReady AI

## Stack
- Frontend: Next.js 16 (App Router), React, TypeScript (strict), Tailwind CSS v4, shadcn-style UI, Recharts.
- Backend: Next.js route handlers, Zod validation, bcryptjs, jose.
- Database: PostgreSQL via Prisma 7 (`@prisma/adapter-pg`).
- AI: Google Gemini (`@google/genai`) server-side only.
- PDF: `unpdf` (PDF.js) server-side text extraction.

## Layers
1. UI (`src/components`, `src/app/(dashboard)`): forms, result views, loading and error states.
2. API (`src/app/api`): authenticated route handlers, Zod input validation, error mapping.
3. AI (`src/lib/ai`): Gemini gateway (`gemini.ts`), schemas (`schemas.ts`), feature prompts.
4. Domain (`src/lib/resume`, `src/lib/jobs`): PDF checks, ATS heuristic, deterministic skill matching and scoring.
5. Data (`src/lib/server`, `src/lib/db`): Prisma client, ownership-scoped queries, result persistence, locks.

## Data flow
- Resume upload: client -> `/api/resume/upload` -> validation + PDF.js extraction -> `Resume` row (metadata + text only).
- Analysis: client -> `/api/resume/analyze` -> Gemini -> Zod validation -> `ResumeAnalysis` row.
- Job match: client -> `/api/jobs/match` -> Gemini for relevance + server skill verification -> `JobDescription` + `ResumeAnalysis`.
- Interview: client -> start/answer/finish routes -> server-held session state -> `InterviewSession` + `InterviewAnswer`.
- Roadmap: client -> `/api/roadmap/generate` -> Gemini -> `CareerRoadmap` with progress JSON.

## Security
- Passwords hashed with bcrypt (cost 12).
- Signed JWT session cookie (httpOnly, sameSite, secure in production).
- Every query includes the signed-in `userId`; foreign records return 404.
- Secrets stay on the server; only safe booleans reach the client.
- AI output and API input are validated with Zod before use.
- Resume text is wrapped in boundary tags and the prompt ignores embedded instructions.

## Reliability
- In-process lock prevents duplicate AI calls.
- Duplicate analyses are reused from the database.
- Missing AI key returns 503 `AI_NOT_CONFIGURED` instead of fake data.
- Interrupted interviews remain `IN_PROGRESS` and do not corrupt completed results.