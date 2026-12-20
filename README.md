# Anur's plugin feed

Which plugin versions Anur's Macs get: `plugins.json` names each plugin's repo and the version of its GitHub release.
`pnpm release` takes those releases as built, signs the index with Anur's plugin key and uploads it to `apps.heyanur.ai/plugins/`.
The app checks that signature, so it installs nothing anyone else wrote.

## Ship a plugin

1. In the plugin's repo: bump `version` in `manifest.json` and merge to main. Its Actions test it and make the GitHub release.
2. Within half an hour a PR here, "Ship <id> <version>", names that version in `plugins.json` (`.github/workflows/bump.yml`).
3. Merge it. That signs and publishes the feed (`.github/workflows/publish.yml`): only what's newer than the live feed goes up.

By hand, from a clean, pushed main: `pnpm release`. `node scripts/bump.mjs --dry` says what PRs it would open.

`pnpm check` is the dry run: what would ship, and stops on a version whose file changed since it was published.
`pnpm feed <dir>` writes a signed feed into a folder, to try in the app with `ANUR_PLUGIN_FEED`.

A plugin taken out of `plugins.json` leaves the feed at the next release; `check` says so first.

In Actions: the `PLUGIN_SIGNING_KEY` secret (the key's PEM text) and the AWS role `plugin-feed-publish`, which only this repo's main can take (HeyAnurAI/AnurService's `PluginFeedStack`). On a Mac: `gh` signed in, the key in the Keychain (`anur-plugin-signing`) or `~/.anur-release/plugin-signing.pem`, and the `aws-anur` profile.

| Plugin | Repo                              |
| ------ | --------------------------------- |
| Git    | HeyAnurAI/git-plugin              |
| Linear | HeyAnurAI/linear-plugin           |
| Video  | HeyAnurAI/video-plugin (Mac only) |
