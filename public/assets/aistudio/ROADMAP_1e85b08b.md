# Roadmap

What this project is, and what it would take to put it in front of strangers.
Written down because "it works on my laptop" and "it is ready for users" are
different claims, and the gap between them is mostly not code.

## Where it stands

Complete and working, single user, one machine:

- Upload a PDF, TXT or MD, get passages that keep their page numbers
- Ask a question, get an answer with citations, or a refusal when the notes do not cover it
- Practice questions from the same passages
- Model choice per account: Gemini, Groq, local Ollama, or no model
- Auth, daily quotas, rate limiting, structured logs, metrics, health checks
- Container, compose stack, CI that lints, types, tests and boots the image
- Terraform for AWS, written to be reviewed, never applied
- 71 tests, no network needed

## Before one other person's data touches it

These are the must-haves. Roughly 50 to 60 hours.

1. **Hosting, domain, HTTPS.** Apply the Terraform or deploy the container
   somewhere managed. Costs money from the first minute it is public.
2. **Legal pages.** Terms of service, privacy policy, and a plain statement that
   free-tier Gemini or Groq requests leave the machine. India's DPDP Act applies
   if users are in India, GDPR if anywhere in Europe.
3. **Data lifecycle.** Account deletion that really deletes, an export of
   everything a user uploaded, and a stated retention period.
4. **Auth lifecycle.** Email verification and password reset (needs a mail
   provider), login attempt limits by IP, and a move from `localStorage` to an
   `HttpOnly` cookie with CSRF protection.
5. **Ingestion limits that are honest.** Either add OCR, or state clearly that
   scanned PDFs are not supported and cap uploads per plan.
6. **Operations.** Error tracking, uptime monitoring, a staging environment, and
   one tested backup and restore.
7. **A cost ceiling.** If a paid model key is ever added, cap spend per account
   rather than relying on the daily question count.

## After that, in rough priority

1. Background queue for indexing, so a large PDF does not hold a request open
2. Streaming answers, because waiting four seconds with no feedback feels broken
3. A real evaluation set: fifty questions with known answers, scored on every
   change, so retrieval tuning stops being guesswork
4. Semantic embeddings by default, and pgvector once a corpus outgrows brute force
5. Per-answer feedback triage in an admin view, so the feedback table is acted on
6. PWA install and offline reading of saved notes
7. Safari and iOS device testing, then a proper accessibility audit by a person

## What this deliberately is not

- Not multi-tenant with per-organisation isolation. One database, one schema.
- Not a paid product. There is no billing, no plans, no invoices.
- Not a mobile app. The web interface is responsive, not native.

## Honest estimate

What exists is 25 to 35 hours of engineering if someone wrote it by hand. A
version that strangers can safely use is a further 90 to 130 hours, of which the
must-have list above is about half. Ongoing cost to keep it online: roughly 20 to
50 US dollars a month, plus a domain, plus a couple of hours a week of upkeep.
