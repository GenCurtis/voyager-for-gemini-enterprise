# Maintainer notes

[GenCurtis/voyager-for-gemini-enterprise](https://github.com/GenCurtis/voyager-for-gemini-enterprise) owns this project’s source, pull requests, and release assets. [Voyager](https://github.com/voyager-crew/voyager) is the upstream source for shared extension code and consumer-site features.

## Repository workflow

- Clone the Enterprise repository as `origin`. Add upstream Voyager as an optional read remote when comparing features or porting a fix.
- Start changes on a topic branch and review them against the Enterprise repository’s default branch. Check that the push remote points to GenCurtis’s repository before publishing a branch.
- Follow the [contribution guide](.github/CONTRIBUTING.md). Keep GitHub-facing installation and compatibility information in the [project README](README.md). The [feature matrix](.github/docs/enterprise/FEATURE_PARITY.md) records what each browser and deployment has demonstrated.
- The [architecture map](.github/docs/enterprise/ARCHITECTURE.md), [decisions](.github/docs/enterprise/DECISIONS.md), and [backlog](.github/docs/enterprise/BACKLOG.md) record maintainership and open work.

## First release

The initial distribution target is a browser-ready Chromium package in this repository’s [GitHub Releases](https://github.com/GenCurtis/voyager-for-gemini-enterprise/releases). CI uploads a Chromium preview for test installation after checking the production package. Use the [release template](.github/RELEASE_TEMPLATE.md) to describe the asset, verified browser, and deployment scope.

Before publishing, verify the packaged extension on a clean browser profile and an Enterprise test conversation. Reconcile the remaining test failures and verify the browser-facing description, permissions, and upgrade behavior. Existing Firefox and Safari build checks provide development coverage. Native installation, extension/store identities, signing, Google Drive OAuth, GitHub Pages, and store publication need decisions and credentials owned by the Enterprise project.

This checkout retains upstream workflows that expect Voyager’s stores, signing environments, and publishing identities. Treat those workflows as upstream references while developing the Enterprise release path.

## Integration boundaries

- The `gemini-enterprise` catalog site owns the organization host, bundled plugins, and host selectors. `src/pages/content/enterpriseShadowDom.ts` adapts queries and observation within the extension’s isolated world for that host.
- The export bridge observes the page’s own session response. The reader validates the request path and session identity before using the capture. The mounted DOM reader remains the fallback. Export evidence and known feature gaps are tracked in the [feature matrix](.github/docs/enterprise/FEATURE_PARITY.md).
- The installation path and resulting extension ID matter when testing upgrades of unpacked builds. The Firefox identifier and Drive OAuth client were inherited. See the [release task pool](.github/docs/enterprise/BACKLOG.md) for their release status.
