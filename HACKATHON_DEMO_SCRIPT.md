# Hackathon Demo Script – HireReady AI

## Demo credentials
- Email: demo@hireready.ai
- Password: Demo1234

## 5-minute flow

1. Open the landing page. Show the product pitch: resume analysis, job matching, resume improvement, mock interviews, career roadmap.
2. Sign in with the demo account. Show the dashboard overview.
3. Resume Analyzer:
   - Open Resume Analyzer. The demo resume is already uploaded.
   - Run analysis (needs GEMINI_API_KEY). Show ATS score breakdown, strengths, weaknesses, suggestions.
   - Explain that the ATS score is a transparent heuristic, not a black-box AI score.
4. Job Matcher:
   - Open Job Matcher. Select the demo resume.
   - Paste a frontend job description. Click Analyze Match.
   - Show match percentage, skill gap chart, matched and missing skills, relevant experience and projects.
   - Explain deterministic skill verification: invented skills are removed.
5. Resume Improver:
   - Open Resume Improver. Select the demo resume.
   - Choose Impactful tone, target role "Full Stack Developer".
   - Show before/after cards, accept one suggestion, show it is saved separately and the original resume is unchanged.
6. Mock Interview:
   - Open AI Mock Interview. Select the demo resume and a job description.
   - Choose Mixed interview, Medium difficulty, 3 questions.
   - Answer one question by voice (show mic + transcript) or text.
   - Show score, correct points, missing concepts, mistakes, improvement advice and suggested answer.
   - Finish to show the final report: overall score, topic-wise performance, strengths, weaknesses, recommended topics.
7. Career Roadmap:
   - Open Career Roadmap. Use the demo resume and a job description.
   - Generate roadmap. Show skill plan, phases, tasks, projects.
   - Check a task and show progress updates.
8. Results:
   - Open Results. Show saved items and open one to confirm persistence.
9. Wrap up:
   - Mention privacy: each user sees only their own data.
   - Mention fallbacks: text works when voice is unavailable; clear errors when AI key is missing.

## Backup plan if AI key is missing
- The app still loads and shows clear "AI not configured" errors.
- Use the pre-created demo resume to show upload, parsing and UI states.