# Contributing

Small, focused pull requests are welcome. This is a personal project, so the
fastest way to get a change in is to open an issue first and describe what you want
to change and why.

## Before you open a pull request

1. Run the tests. They need Node 22 or newer and nothing else:
   ```bash
   node --test --experimental-strip-types src/lib/*.test.ts
   ```
2. Run the app and click through the view you touched:
   ```bash
   npm install --legacy-peer-deps
   npm run dev
   ```
3. Keep the change to one subject. A fix and a refactor in the same pull request is
   two pull requests.

## Style

- TypeScript, no `any` where a real type will do.
- Comments explain why, not what.
- New behaviour in `src/lib` comes with a test next to it, named `*.test.ts`.

## What will not be accepted

- Anything that sends notes or answers to a third-party service without saying so
  in the README.
- A feature that only works with a paid key.
- Reformatting whole files to make a two-line change.

## Licence

By contributing you agree your work is released under the MIT licence in
[LICENSE](LICENSE).
