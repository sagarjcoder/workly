# Workly

Workly is open-source project management software for small teams and larger organizations. Host it on your own laptop, VM or server. A team of 10–20 can start with one machine and a PostgreSQL database.

- Organize teams into workspaces and manage membership by project.
- Track issues on customizable boards with priorities, labels, assignees and due dates.
- Plan sprints, estimate story points and follow progress.
- Link parent issues and blockers, track time, upload files, mention teammates and edit comments.
- Map columns to progress states, archive and restore issues, and preview CSV imports.
- Invite by email or link, control membership and transfer ownership. Monitor project changes with automatic refresh.

## Run Workly

Install Git and Docker with Compose v2.24 or newer. The first build needs internet access.

```sh
git clone https://github.com/sagarjcoder/workly.git
cd workly
docker compose up -d --build --wait
```

Open [setup](http://localhost:3000/setup) locally or over HTTPS. From the same Compose project on the VM, read the private operator key.

```sh
docker compose exec backend cat /var/lib/workly/setup-key
```

Paste the key into the setup page. Keep it private, including during screen recordings. Choose bundled or external PostgreSQL, test your mail server and optional Kafka, then create the first workspace owner. New installations default to invite-only. Sign in, create a project and add accepted teammates to it. Reopen `/setup` with the key to manage connectors and access.

**Small VM deployment** — For a team of about 20, start with 2 GB of RAM for light use and leave Kafka off. Docker builds may require more memory. [See the deployment guide for sizing, HTTPS and backups](DEPLOYMENT.md).

Port **3000** binds to all interfaces by default. Limit network access before starting the VM. For a local-only install, prefix startup with `WORKLY_BIND=127.0.0.1`. Existing Go installations retain their earlier signup policy until configured. Back up before upgrading.

## What runs

The Go API and Next.js web app share one public address. PostgreSQL 16 stores all work, including in-app notifications. A one-time initialization container generates credentials. There is no required `.env` file, Java runtime or message broker.

| Setup | Command from the repository root |
| --- | --- |
| Bundled PostgreSQL | `docker compose up -d --build --wait` |
| External PostgreSQL via setup or `DATABASE_URL` | `docker compose -f compose.app.yml up -d --build --wait` |
| Bundled PostgreSQL and Kafka | `docker compose -f docker-compose.yml -f compose.kafka.yml up -d --build --wait` |
| External PostgreSQL and bundled Kafka | `docker compose -f compose.app.yml -f compose.kafka.yml up -d --build --wait` |

For an existing Kafka cluster, set `KAFKA_BOOTSTRAP_SERVERS` in `.env` and use either PostgreSQL command without the Kafka file. See [configuration examples](.env.example) and [backups, upgrades and TLS](DEPLOYMENT.md).

## Development

- [Backend](workly-backend/) uses Go, pgx, bcrypt, JWT and franz-go. Run `go test ./...` and `go vet ./...` from that folder.
- [Frontend](workly-frontend/README.md) uses Next.js, React and TypeScript.
- [Swagger UI](http://localhost:3000/swagger-ui/) and the [OpenAPI definition](workly-backend/openapi.json) cover the HTTP API.
- Run `python3 tests/smoke.py http://127.0.0.1:3000` on a **disposable test instance**. It creates test accounts and projects, exercises the non-mail API, and checks permissions, token rotation and transaction rollback. Some test data remains. See [the testing guide](tests/README.md) for isolated setup, the 20-account collaboration check and the Chromium suite.

## License

Workly is distributed under the [MIT License](LICENSE). Third-party dependencies and fonts retain their own licenses.
