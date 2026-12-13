# Releasing

1. Add a changeset for each affected public package with
   `corepack pnpm changeset`.
2. Push the changeset to `main`. The Changesets workflow opens a version PR and
   updates package versions and changelogs.
3. Merge that PR and push a `v*` tag matching the release version.
4. The tag-triggered **Publish packages** workflow runs a dry run by default.
   Review its output.
5. To publish, manually dispatch the workflow using that tag as the ref and set
   `dry_run` to `false`. The run requires `NPM_TOKEN` and enables npm provenance.

Dry runs do not publish packages or require npm credentials. All published
packages use unscoped names: `kinetic-motion`,
`kinetic-motion-render-canvas`, and `kinetic-motion-cli`; no npm organization is
required.
