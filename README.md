# StudySage

[![License: MIT](https://img.shields.io/github/license/pro-gaurav-jects/StudySage)](LICENSE)

A study assistant for your own notes: ask a question, get an answer built from the
passages that match it, with the page each passage came from. The same passages
become practice questions.

This is a browser app written in TypeScript: React 19 for the interface, a small
Express server for the two things the browser cannot do itself, and a retrieval
layer that runs on your machine. It works with no model at all, in which case it
quotes your notes instead of paraphrasing them. A local Ollama model is optional.

## What works today

- **Answers from your material only.** PDF, TXT and Markdown files are split into
  passages with their page numbers kept, then ranked with a hybrid of cosine
  similarity and BM25. Scanned PDFs fall back to OCR in the browser.
- **Every answer carries its sources.** Citations map back to the passage and the
  page, and you can open the passage to read the original lines.
- **It refuses instead of guessing.** If nothing clears the relevance threshold,
  the answer says so and returns no citations.
- **Practice questions from the same passages.** Fill-in-the-blank cards, one at a
  time, with the source sentence shown after you answer.
- **A model selector you can see.** No model, or a local Ollama model. A provider
  that is not reachable shows up as unavailable with the reason, rather than
  failing when it is picked.
- **Everything else in the app**: a notes workspace with search, memory cards with
  spaced repetition, a mind map canvas, a study streak map, study groups with share
  packs, PDF export, dark mode, and a landing page that runs without an account.

## What it does not do yet

Honest list, so nobody is surprised:

- **No hosted model provider.** Google Gemini support was removed in
  `eb38395`. Answers come either from the extractive mode or from a local Ollama
  instance.
- **No test script in `package.json`.** The 83 tests under `src/lib` use
  `node:test`, but they need Bun or tsx to resolve extensionless imports, and
  `npm test` does nothing yet.
- **No CI.** Nothing runs the tests or a build on push.
- **Sign-in is optional and untested outside this app's origin.** Google sign-in is
  used for Drive sync, Classroom and Contacts. It needs a Firebase web app whose
  authorised origins include wherever you serve the app.
- **Group sync is local.** Study groups are stored in the browser and shared as a
  pack; there is no server-side group store.
- **`public/assets/aistudio/` still holds files from an earlier Python prototype**
  (its README, roadmap, docker-compose and requirements). They are served as static
  files and nothing imports them. Left in place rather than deleted.

## Stack

| Layer | What it is |
| --- | --- |
| Interface | React 19, TypeScript, Tailwind CSS 4, `lucide-react` icons |
| Build | Vite 8 (Rolldown), `tsx` to run the server |
| Server | Express 4, two endpoints that need to leave the browser |
| Retrieval | Cosine similarity + BM25 over passages, in `src/lib/rag.ts` |
| Documents | `pdfjs-dist` for text, `tesseract.js` for OCR, `jspdf` for export |
| Canvas | `three` for the mind map |
| Auth (optional) | Firebase Auth with Google, plus Drive / Classroom / Contacts scopes |

## Run it

Needs Node 22 or newer.

```bash
git clone https://github.com/pro-gaurav-jects/StudySage.git
cd StudySage
npm install --legacy-peer-deps
cp .env.example .env      # optional, the defaults are fine
npm run dev
```

Open http://localhost:3000. The landing page works with no account. To try the
workspace, use the sample notes that ship with the app, or upload your own PDF.

`--legacy-peer-deps` is needed because `package.json` pins `esbuild@^0.25` while
Vite 8 asks for `^0.27`. The app runs fine either way; the flag just stops npm
from refusing to install.

Production build:

```bash
npm run build
NODE_ENV=production npm start
```

`npm run dev` serves the app through Vite's middleware, so nothing is built.
`npm start` without `NODE_ENV=production` will fail, because there is no `dist/`
to serve.

## Configuration

All optional. See `.env.example`.

| Variable | Default | What it does |
| --- | --- | --- |
| `PORT` | `3000` | Port the Express server listens on |
| `RATE_LIMIT_PER_MINUTE` | `10` | Per-IP limit on `/api/ask` and `/api/ask/stream` |
| `OLLAMA_BASE_URL` | `http://localhost:11434` | Where to find Ollama |
| `OLLAMA_MODEL` | `llama3.2:3b` | Model to ask, if Ollama is running |

With no Ollama, the app still answers, from your notes directly. That mode is the
default in the model picker.

## API

| Endpoint | Method | Purpose |
| --- | --- | --- |
| `/api/health` | GET | Liveness, uptime |
| `/api/ready` | GET | Readiness, including whether Ollama answers |
| `/api/providers` | GET | Which answer modes are available, and why |
| `/api/metrics` | GET | Request and latency counters |
| `/api/ask` | POST | Answer a question from supplied passages |
| `/api/ask/stream` | POST | The same, streamed |
| `/api/import-url` | POST | Fetch a web page or a YouTube transcript as notes |

`/api/import-url` refuses private and loopback addresses before fetching, and the
ask endpoints are rate limited per IP.

## Repository layout

```
server.ts                 Express server and the API
index.html                Vite entry document
src/App.tsx               Application shell, state, routing between views
src/components/           One file per view or panel
src/lib/                  Retrieval, PDF, OCR, sync, spaced repetition, tests
src/data/                 Sample notes and sample memory cards
public/                   Static assets
firebase-applet-config.json  Firebase web config (public client keys)
```

## Tests

83 test cases across 15 files in `src/lib`, written with `node:test` and
`node:assert`. They cover retrieval scoring, PDF export, spaced repetition, URL
import guards, Drive sync helpers, groups, the streak map and the rate limiter.
They do not cover React components.

The tests import their sibling modules without file extensions, so plain
`node --test` cannot resolve them. Run them with a resolver:

```bash
bun test                                   # bun.lock is committed
# or
npx tsx --test src/lib/*.test.ts
```

There is no `test` script in `package.json` and no CI, so nothing runs these on a
push yet.

## Privacy

Notes and answers are kept in the browser's local storage. Nothing is sent to a
third party unless you pick Ollama, which talks to your own machine. Google
sign-in, if you use it, is the exception: it talks to Google, for Drive and
Classroom.

`firebase-applet-config.json` holds a Firebase web API key. Those keys are public
by design, but the Firebase project behind them must have security rules that
match that, and the key in this file belongs to a project set up for development.

## Licence

MIT. See [LICENSE](LICENSE).
