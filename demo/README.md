# InterviewMate demo walkthrough

This walkthrough exercises the complete profile-to-learning loop with the bundled demo assets.

## Assets

- `../output/pdf/interviewmate-demo-resume.pdf`: text-based resume accepted by the PDF upload flow.
- `job-backend-intern.json`: target JD content for the Candidate Profile page.
- `backend-interview-notes.md`: source-attributed knowledge document for the Knowledge Base page.

## Walkthrough

1. Start the server and web app, then open `http://127.0.0.1:5173`.
2. On Candidate Profile, initialize `demo@interviewmate.local` with display name `Lin Chen`.
3. Upload the demo resume and create a Backend Intern target job with the values in `job-backend-intern.json`.
4. Open Knowledge Base and import `backend-interview-notes.md`.
5. Create a `BACKEND_INTERN` comprehensive interview using the selected resume and job. A short demo can use 2 primary questions, 1 follow-up per question, and 15 minutes.
6. Start the interview, answer each question, and observe Agent progress through the resumable SSE stream.
7. Complete the interview and open its report. Review the four score dimensions, turn evidence, knowledge gaps, and skill status changes.
8. Open Learning, generate a 3-day study plan from the completed interview, start a task, and submit a retest score. A score of 80 or more verifies the related skill and can resolve a gap once every linked task passes.

Model wording and scores are nondeterministic in a live run. Automated tests use Pi's local Faux Provider and remain deterministic without an API key.
