## What changed

<!-- One or two sentences. Link the issue if there is one. -->

## Why

<!-- The reason for the change, not a restatement of the diff. -->

## Checklist

- [ ] `npm run lint` passes
- [ ] `npm run typecheck` passes
- [ ] `npm test` passes, and behaviour I added or changed has a test
- [ ] `node scripts/check-source-bytes.mjs` passes
- [ ] No new dependency — or the PR says what it buys and why the platform cannot do it
- [ ] No `any`, no TODOs, no stubs, no dead code left behind
- [ ] Privacy model unchanged: no network request, no telemetry, no analytics, no
      third-party script, and nothing written outside the user's own device
- [ ] If the CSP or security headers in `next.config.mjs` had to change, the PR
      explains which feature required it and why nothing narrower works

## Tested against

<!--
Which PDFs, and on what. These drive most of the bugs here:
page count, file size, scanned vs text, forms, encryption, unusual fonts/CJK.
Plus browser + OS.
-->
