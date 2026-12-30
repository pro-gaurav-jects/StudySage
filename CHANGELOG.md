# Changelog

All notable changes to this project. Dates are ISO, versions follow
[Semantic Versioning](https://semver.org/).

## [1.0.0] - 2026-12-30

The first tagged release. It marks the state of the application as it stands
today, not a rewrite: everything below already existed in the repository, and this
release exists so there is a stable, citable version of it.

### Added

- README covering what the app does, what it does not, how to run it, the API and
  the layout of the repository.
- CHANGELOG, CONTRIBUTING, MIT licence, issue templates.

### In the application at this point

- Retrieval over PDF, TXT and Markdown notes, with page numbers preserved, hybrid
  cosine + BM25 scoring, and a relevance threshold that produces a refusal rather
  than a guess.
- Extractive answers with no model installed, and optional answers from a local
  Ollama model.
- Practice questions generated from the same passages, memory cards with spaced
  repetition, a mind map canvas, a study streak map and study groups.
- PDF import with an OCR fallback, URL and YouTube import, and PDF export.
- Express API with health, readiness, provider, metrics, ask, streaming ask and
  import endpoints, a per-IP rate limiter and JSON logs.
- 83 test cases across 15 files for the library layer.

### Changed

- Google Gemini support and its provider configuration were removed (`eb38395`),
  so the app is local-only for generation.

### Known gaps

- No test script in `package.json` and no CI.
- Google sign-in is configured for the development Firebase project only.
- Study groups are stored per browser, not on a server.
- Files from an earlier Python prototype remain under `public/assets/aistudio/`.
