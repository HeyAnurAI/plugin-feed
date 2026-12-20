# Anur's plugin feed

Which plugin versions Anur's Macs get: `plugins.json` names each plugin's repo and the version of its GitHub release.
`pnpm release` takes those releases as built, signs the index with Anur's plugin key and uploads it to `apps.heyanur.ai/plugins/`.
The app checks that signature, so it installs nothing anyone else wrote.

## Ship a plugin

1. In the plugin's repo: bump `version` in `manifest.json`, push to main, `pnpm release` (tests, builds, GitHub release).
2. Here: change its version in `plugins.json`, commit and push to main.
3. `pnpm release` from main: publishes only what's newer than the live feed.

`pnpm check` is the dry run: what would ship, and stops on a version whose file changed since it was published.
`pnpm feed <dir>` writes a signed feed into a folder, to try in the app with `ANUR_PLUGIN_FEED`.

A plugin taken out of `plugins.json` leaves the feed at the next release; `check` says so first.

Needs: `gh` signed in (the releases are private), the signing key (Keychain `anur-plugin-signing`, else `~/.anur-release/plugin-signing.pem`), and the `aws-anur` profile to release.

| Plugin | Repo                                                                                         |
| ------ | -------------------------------------------------------------------------------------------- |
| Git    | HeyAnurAI/git-plugin                                                                         |
| Linear | HeyAnurAI/linear-plugin                                                                      |
| Video  | HeyAnurAI/video-plugin (released, not in the feed yet: its kit can't reach a customer's Mac) |
