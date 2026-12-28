# StudySage

Upload your notes. Ask questions in plain English. Get answers with the page they
came from, and turn the same notes into practice questions.

![The answer view, with citations and the page each one came from](docs/screenshot-answer.png)

I built this as a final-year project, with two goals pulling in the same
direction: something I would actually use to revise, and something that shows the
boring parts of engineering that a tutorial clone skips. It runs on a laptop with
no cloud account, no API key and no model download. Everything in it is free and
open source, and nothing asks for a card.

## What it does

- **Answers from your material only.** Upload a PDF, TXT or MD. The app splits it
  into passages, keeps the page number, and retrieves the ones that match your
  question.
- **Every answer carries its sources.** Citation numbers in the text map to the
  passage and page underneath. Open a citation to read the original lines.
- **It refuses instead of guessing.** If nothing in your notes clears the
  relevance threshold, the answer says so and returns no citations.
- **Practice questions from the same passages.** Fill-in-the-blank cards, one at a
  time, with the source sentence revealed after you answer.
- **A model selector you can see.** Google Gemini, Groq, a local model, or no
  model at all. The choice is saved to your account. A provider without a key
  shows up as unavailable with the reason, rather than failing when picked.
- **Feedback in the app.** Rate an answer with one click, or leave a comment about
  the app. It goes into the same database, not a third party form.

![The workspace, with the document rail and the composer](docs/screenshot-dashboard.png)

## Run it

Needs Python 3.10 or newer. No Docker, no keys.

```bash
git clone https://github.com/pro-gaurav-jects/studysage.git
cd studysage
python -m venv .venv && source .venv/bin/activate
pip install -e ".[dev]"
uvicorn app.main:app --reload
```

Open http://127.0.0.1:8000, create an account, and upload
`sample_data/sample-notes.pdf`. Then ask:

> Where do the light-dependent reactions happen and what do they produce?

You should get the thylakoid membrane answer, cited to page 1.

Prefer Docker:

```bash
docker compose up --build     # app + Postgres + Redis
```

There is also a command line, mostly so the first five minutes are quick:

```bash
python -m app.cli seed        # demo account, sample notes indexed
python -m app.cli ask "what are limiting factors"
python -m app.cli providers   # what this machine can actually use
```

## Choosing a model

Out of the box the app uses **no model**: it quotes your notes rather than
paraphrasing them, which is accurate, fast, and needs nothing installed. When you
want written answers, pick one of these. All four are free to use.

| Provider | Setup | Where your text goes |
| --- | --- | --- |
| Google Gemini | `GEMINI_API_KEY` from AI Studio. Free tier, no card | Google's servers |
| Groq | `GROQ_API_KEY`. Free tier, no card | Groq's servers |
| Local model | Install Ollama, then `ollama pull llama3.2:3b` (about 2 GB) | Nowhere, it runs on your machine |
| No model | Nothing | Nowhere |

`LLM_PROVIDER=auto` tries them in that order and falls back until something
works.

Two things I want to be straight about, because they are easy to get wrong:

**The free tiers are not private.** Google states that data sent on the Gemini
free tier may be used to improve its products. Do not put anything confidential
through it. For real notes, run the local model: it is slower and a 3B model is
noticeably worse at prose, but nothing leaves the machine.

**The rate limits are not fixed numbers.** They depend on your project, the model
and the region, and they change. Both consoles show your own limits: AI Studio
under rate limits, Groq on its API keys page. This repo does not hardcode a figure
it would have to keep updating. When you do hit a limit, the app answers from your
notes anyway and tells you which provider is throttled and what to switch to.

Swapping in another provider is three environment variables, because the client
speaks the OpenAI chat-completions format:

```bash
LLM_PROVIDER=openai
OPENAI_BASE_URL=http://localhost:8001/v1   # vLLM, llama.cpp, anything compatible
OPENAI_MODEL=your-model
OPENAI_API_KEY=...
```

## How an answer is actually produced

1. **Extract.** `pypdf` pulls text per page. A scanned PDF has no text layer, and
   the app says so instead of indexing an empty document.
2. **Chunk.** Pages split into overlapping passages on sentence boundaries, each
   keeping its page number. A citation is only useful if it can name a page.
3. **Embed.** The default embedder is a hashed bag of words and character n-grams:
   no download, identical output on every machine, honest about being lexical
   rather than semantic. `EMBEDDING_PROVIDER=sentence-transformers` swaps in
   MiniLM for real semantic search.
4. **Retrieve.** Score every passage with `0.6 * cosine + 0.4 * BM25`. The blend
   covers each method's blind spot: embeddings blur exact terms, BM25 misses word
   forms.
5. **Answer.** With a model, a prompt that contains only the retrieved passages
   and an instruction to cite them. Without one, the best matching sentences are
   quoted with their numbers.
6. **Check.** If the answer carries no citation markers, it is marked ungrounded
   and the passages are attached anyway. If no passage cleared `MIN_RELEVANCE`,
   the answer is a refusal.

## The engineering, not just the feature

The AI part is thirty lines of retrieval. The rest is what makes it a service:

| Concern | What is in the repo |
| --- | --- |
| Containers | Multi-stage `Dockerfile`, non-root user, healthcheck; `docker-compose.yml` with Postgres and Redis |
| Infrastructure as code | `infra/terraform`: ECS Fargate, ALB, RDS, S3, Secrets Manager, CloudWatch. Written to be reviewable, never applied |
| CI | `.github/workflows/ci.yml`: ruff, mypy, pytest on 3.10 and 3.12, then builds the image and boots it to check `/health` |
| Auth | PBKDF2-HMAC-SHA256 (310k iterations, parameters stored with the hash), JWT with issuer and expiry, constant-time comparison |
| Usage limits | Per-account daily counters enforced inside the `UPDATE`'s `WHERE` clause so two requests cannot both slip past the limit, plus a per-minute request limiter (memory or Redis) |
| Cost guardrails | Daily upload and question ceilings, max upload size, max page count, one quiz counted as one question |
| Observability | JSON logs with a request id on every line, Prometheus metrics at `/metrics`, `/health` and `/ready` separated on purpose |
| Errors | Stable error codes, plain-language messages, a model failure degrades to a cited answer rather than a 500 |
| Tests | 71 tests: chunking, embedding determinism, retrieval ranking, refusal, auth, quotas, upload validation, feedback, provider availability |
| Docs | `docs/architecture.md`, `docs/ui.md`, `docs/deployment.md`, `docs/runbook.md` |

Deliberate omissions, since a portfolio project should know its own gaps: no OCR,
no streaming responses, no background job queue, no password reset email, and the
JWT lives in `localStorage` (a `HttpOnly` cookie with CSRF protection is the
stronger choice, and `docs/deployment.md` says why it was not taken here).

## Tests and CI

```bash
make test     # pytest
make lint     # ruff + mypy
```

The suite runs in about six seconds and needs no network: the default embedder is
offline, the model layer is absent by design, and the PDF used in tests is built
at test time by `reportlab`.

CI runs the same commands on Python 3.10 and 3.12, then builds the container and
asserts it answers `/health`, so a broken Dockerfile fails the build rather than a
deploy.

## Project layout

```
app/
  main.py          app factory, middleware, routers
  config.py        every setting, validated at startup
  store.py         all SQL
  routers/         auth, documents, ask, quizzes, models, feedback, system
  services/        extraction, chunking, embeddings, retrieval, llm, quiz, quota
  templates/       one page
  static/          styles.css, app.js (no build step)
tests/             71 tests, no network
migrations/        Postgres schema, plus the optional pgvector upgrade
infra/terraform/   AWS stack, documented not applied
docs/              architecture, interface notes, deployment, runbook
sample_data/       the sample notes used in the demo
```

## Known limits

- One process, one machine. Uploads are indexed inside the request; a 300 page PDF
  takes a couple of seconds, but nothing is queued.
- The rate limiter is per process unless `REDIS_URL` is set.
- The default embedder is lexical. Ask it about a synonym your notes never use and
  it will miss. That is the tradeoff for a zero-download default, and it is one
  environment variable away from being fixed.
- Postgres with pgvector is prepared (`migrations/002_pgvector.sql`) but the
  default path is brute-force cosine in Python, which is the right call for
  thousands of chunks and the wrong one for millions.

## Licence

MIT. Use it, fork it, hand it in.
