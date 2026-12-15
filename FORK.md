# Maintainer notes

[GenCurtis/voyager-for-gemini-enterprise](https://github.com/GenCurtis/voyager-for-gemini-enterprise) owns this project’s source, pull requests, and release assets. [Voyager](https://github.com/voyager-crew/voyager) is the upstream source for shared extension code and consumer-site features.

## Repository workflow

- Clone the Enterprise repository as `origin`. Add upstream Voyager as an optional read remote when comparing features or porting a fix.
- Start changes on a topic branch and review them against the Enterprise repository’s default branch. Check that the push remote points to GenCurtis’s repository before publishing a branch.
- Follow the [contribution guide](.github/CONTRIBUTING.md). Keep GitHub-facing installation and compatibility information in the [project README](README.md). The [feature matrix](.github/docs/enterprise/FEATURE_PARITY.md) records what each browser and deployment has demonstrated.
- The [architecture map](.github/docs/enterprise/ARCHITECTURE.md), [decisions](.github/docs/enterprise/DECISIONS.md), and [backlog](.github/docs/enterprise/BACKLOG.md) record maintainership and open work.

## Follow upstream

Once the workflow is on the Enterprise default branch, the [upstream check](https://github.com/GenCurtis/voyager-for-gemini-enterprise/actions/workflows/upstream-check.yml) reports missing upstream commits once a week. Run it from Actions for an immediate check. Its summary links directly to the upstream changes.

In a normal clone where `origin` is the Enterprise repository, configure the upstream remote once.

```sh
git remote add upstream https://github.com/voyager-crew/voyager.git
```

Start each sync from the Enterprise default branch and keep the upstream commit ancestry in the merge.

```sh
git fetch --no-tags origin main
git fetch --no-tags upstream main
git switch -c sync/voyager-main origin/main
git log --oneline HEAD..upstream/main
git merge --no-ff upstream/main
```

Review any conflicts around permissions, Enterprise catalog data, and packaging. Run the lint, type, plugin catalog, and affected test checks, then open the sync PR in the Enterprise repository. Keep the merge commit when landing the sync so the next comparison starts at the new upstream commit.

## Publish an Enterprise release

The upstream plugin engine and data formats use the three-part package version. Browser builds append the fork's numeric `enterpriseRevision` from `package.json`. Keep the first three components equal to the upstream release. Start each new upstream version at revision 1. Increment only the fourth component for each subsequent Enterprise release on that base. For example, 2.4.2.1 is followed by 2.4.2.2 for a fork fix or 2.4.3.1 after adopting upstream 2.4.3.

1. Set the revision and add release notes in `.github/releases/<version>.md`. Run `bun run plugin:release:check` and `bun run verify:pr`.
2. Push the release commit to the Enterprise default branch and wait for CI. Its browser jobs build, privacy-check and package the Chromium ZIP, Firefox unsigned test XPI and macOS Safari web test ZIP. Each filename starts with `voyager-enterprise-<version>-<platform>`.
3. Tag the passing commit `enterprise-v<version>` and push the tag to this repository. The [Enterprise release workflow](.github/workflows/enterprise-release.yml) downloads those three packages from that commit's successful main CI run. It verifies the filenames and embedded versions, then publishes a stable GitHub Release with SHA-256 checksums.

## Integration boundaries

- The `gemini-enterprise` catalog site owns the organization host, bundled plugins, and host selectors. `src/pages/content/enterpriseShadowDom.ts` adapts queries and observation within the extension’s isolated world for that host.
- The export bridge observes the page’s own session response. The reader validates the request path and session identity before using the capture. The mounted DOM reader remains the fallback. Export evidence and known feature gaps are tracked in the [feature matrix](.github/docs/enterprise/FEATURE_PARITY.md).
- The Chromium preview cannot pull prompts from Google Drive through the upstream sign-in relay. The relay accepts only the upstream Chrome and Edge extension IDs. Closing its invalid-link page can surface as `The user did not approve access` in Brave. Use Prompt Manager's JSON export and import to transfer prompts between installations. Drive support requires a stable Enterprise extension identity and a registered OAuth client and callback for that distribution.
- The installation path and resulting extension ID matter when testing upgrades of unpacked builds. The Firefox identifier and Drive OAuth client were inherited. See the [release task pool](.github/docs/enterprise/BACKLOG.md) for their release status.
