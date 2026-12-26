# WebWigo

WebWigo plays local GWC, GWZ and Lua cartridges. Keep simulated movement, source debugging, Stop, Reload, audio and Classic available. Package with `node tools/package-site.cjs --dist`. Install test dependencies with `npm --prefix tests ci` and run `npm --prefix tests run preflight` in addition to paired checks. Keep the pinned engine and Classic distribution intact. Review public changes for private data.

## Shared WebWigo and Explorer player

Before changing either player inspect both current releases and the shared work log. Respect active claims, reserve affected files and leave a handoff. Follow [the paired player procedure](docs/player-pair.md). Check every fix for applicability in both directions. Keep host-specific GPS, saves, debugging, welcome screens, branding and integrations intact. Preserve local work, user data, notices and archives.

WebWigo is the public source of the portable files. Keep private code and test data out. Record both outcomes in `tools/player-fixes.json`, add a regression, sync only the reviewed files and test both players. Run `node tools/player-pair.cjs compare OTHER_ROOT` before release. Never silently resolve differences, bypass a failing check or push without authorization. Verify both sandbox deployments before production.
