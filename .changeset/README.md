Add a changeset for each publishable package change:

```sh
corepack pnpm changeset
```

Choose the affected package and a semver bump. The Changesets GitHub workflow
opens a release PR that updates package versions and changelogs.
