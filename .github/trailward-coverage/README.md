# Trailward authored coverage

Run from the checkout root after `npm ci`:

```sh
npm ci --prefix .github/trailward-coverage
npm --prefix .github/trailward-coverage exec -- playwright install chromium
node .github/trailward-coverage/report.mjs
```

The report serves the real development entry at localhost and exercises a full journey, save/resume, ledger deduplication and reset, escaped traveler names, and engine rules for adverse weather, crossings, hunting and endings. Both authored runtime modules are included; generated application bundles are not counted a second time. The JSON includes a summary and raw counters. It is opt-in and has no CI/deploy effect.

Use `--baseline` to run the original departure-to-arrival scenario only, or `--uninstrumented` to run that scenario against the published entry over localhost. Set `TRAILWARD_CHROMIUM` to use an existing compatible Chromium binary.

The full report also checks blocked browser storage, missing canvas support,
restored journeys with memorials, and interrupted saves in separate browser
contexts. To run with Chromium's sandbox on a compatible local machine, set
`COVERAGE_LOCAL_SANDBOX=1`.
