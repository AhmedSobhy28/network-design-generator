# Contributing

## Setup
```
npm ci
npm run dev      # local dev server
npm test         # engine unit + property tests
npm run build && npm run test:e2e   # browser tests (first time: npx playwright install chromium)
npm run lint
npm run build
```

## Rules of the codebase
- `src/engine` is pure TypeScript: no React, no DOM. Everything the user sees is derived from one `NetworkDesign` object.
- `src/generators` turn the design into text (IOS configs, cabling table, connectivity matrix). They never recompute addresses.
- The connectivity matrix must read the same ACL data the config generator writes.
- Every engine change needs a test in `tests/`.
- Output is deterministic: same input, same output.
- Exported configs use placeholder passwords. Never hard-code real secrets.

## Commits
Small commits with a clear message: `engine: add VLSM allocator`, `ui: add inspector drawer`.
