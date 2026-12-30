# Contributing to Workly

Our reference installation is a small team running Docker Compose on one VM. Keep basic workflows usable with just the web app, API and PostgreSQL. Make additional services opt-in.

## Start a change

1. Check existing issues and describe the workflow you want to improve. For sensitive reports, follow [SECURITY.md](SECURITY.md).
2. Fork the repository, create a branch and follow the [test setup](tests/README.md). Keep real credentials, customer data, dumps and local configuration out of your branch.
3. Keep changes focused. Include a regression test and write down what someone should see after the change. For UI work, check keyboard navigation, light and dark themes and a narrow viewport.
4. Open a pull request with the commands you ran and any limits on testing. Use fictional data in screenshots.

## Checks

```sh
(cd workly-backend && go test -race ./... && go vet ./...)
(cd workly-frontend && npm ci && npm run lint && npx tsc --noEmit)
```

Use the [Docker checks](tests/README.md) for cross-service changes. Exercise permission failures as well as success cases. Update the OpenAPI definition and smoke test when changing workspace endpoints.

Add new numbered migrations for database changes. Register them in the startup migration list. Test both an empty database and an upgrade from an earlier copy. Document backup, recovery, new environment variables and any effect on resource usage. Preserve the database selection on installed servers.
