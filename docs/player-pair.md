# WebWigo and Explorer player changes

WebWigo owns the portable player files listed in `tools/player-pair.cjs`. Explorer ships the same reviewed files in its local site, so play and cold starts never require a second website. The lock records the expected version of each host. Only the combined review fingerprint, review ID and product name are served in `player-pair.json`.

## When fixing either player

1. Start with both current release branches, inspect unmerged work and check for an equivalent fix in the other player. Reproduce on both. Record a specific reason when the behavior belongs to one host. Preserve existing tests and saved games.
2. Edit the portable code once in WebWigo. If a fix originated in Explorer, isolate its portable part and review it before including it in the public repository. Never copy a private tree, credentials, local downloads or user data.
3. Append to [the fix tracker](../tools/player-fixes.json) in WebWigo with a unique ID, the behavior, both outcomes and the regression test. Each outcome begins with `fixed - `, `covered - ` or `specific - ` and a reason. An unresolved entry blocks review. To correct history append a superseding entry.
4. From either root run `node tools/player-pair.cjs sync OTHER_ROOT`. This copies only the named common files from WebWigo into Explorer. It refuses to overwrite independent edits. Review both diffs, including host adapters and assets for offline play.
5. Install dependencies in each checkout with `npm ci` in Explorer and `npm --prefix tests ci` in WebWigo. Install Playwright Chromium and WebKit from the respective dependency folders. Run the affected project suites. From either root run `node tools/player-pair.cjs review OTHER_ROOT NEW_ID`. This packages and tests both players before writing either review. Then run `node tools/player-pair.cjs compare OTHER_ROOT`. Keep the tracker, both reviews, tests and host changes together.
6. Get explicit release approval. Publish both sandbox branches first. Use `node tools/player-pair.cjs verify` to confirm the pair, then `node tools/player-tests.cjs https://sandbox.webwigo.pages.dev/` and `node tools/player-tests.cjs https://sandbox.wherigo-explorer.pages.dev/`. Check existing host suites and physical devices when relevant. Promote the same approved commits to WebWigo master and Explorer main only after both sandboxes pass. Verify both production stamps and exercise both live players.

## What is shared

- The screen queue, image delivery, typed questions, message and list templates, command gestures, scrolling, dark player rules, layout, map viewport and heading are paired. The same test uses a generated local cartridge on both engines. No test cartridge is sent to a server.
- Map adapters keep their own controls. WebWigo owns simulated movement, debug and embed, source loading, device looks and Classic. Explorer owns real GPS, permission recovery, the welcome page, offline cache, save migration and grouped notifications. Do not exchange engine binaries or replace one app's loader with the other.
- Host changes under js, css, the entry page, release scripts and selected engine or offline manifests are also fingerprinted. A change in either host requires a recorded decision for both. Engine compatibility and actual device behavior still need their own tests.

## Enforcement and recovery

GitHub checks the source review and exercises the candidate and the other sandbox. Live branch jobs compare both sandbox fingerprints. Cloudflare Pages independently rejects unreviewed input on each site and refuses a production build if either sandbox is unreachable or mismatched. This gate does not read private GitHub Actions results. Review failed checks before promoting. A partial sandbox rollout can report a mismatch until both deployments finish. Rerun verification after the second deployment.

Keep the previous working commits available. For a regression stop promotion, revert the affected changes in a new reviewed pair, retest old saves and repeat the sandbox sequence. Never clear browser storage, rewrite branch history or erase an independent fix to make the checks pass.
