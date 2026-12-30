# Workly

Workly is open-source project management software for small teams and larger organizations. Host it on your own laptop, VM or server. A team of 10–20 can start with one machine and a PostgreSQL database.

- Organize teams into workspaces and manage membership by project.
- Track issues on customizable boards with priorities, labels, assignees and due dates.
- Plan sprints, estimate story points and follow progress.
- Collaborate through comments, subtasks, invitations, notifications and activity history.

## Run Workly

Install Git and Docker with Compose v2.24 or newer. The first build needs internet access.

```sh
git clone https://github.com/sagarjcoder/workly.git
cd workly
docker compose up -d --build --wait
```

Open [Workly](http://localhost:3000) or use `http://<your-server>:3000` on a private network. Register to create your first organization, then create a project. Share invite links with teammates and add accepted members to the relevant projects.

The default publishes port **3000** on all interfaces. Registration is open and email ownership is not verified. Keep access restricted to trusted users. For a local-only install, prefix the startup command with `WORKLY_BIND=127.0.0.1`. [Read the deployment guide](DEPLOYMENT.md) before exposing the service or upgrading an existing installation.

## What runs

The Go API and Next.js web app share one public address. PostgreSQL 16 stores all work, including in-app notifications. A one-time initialization container generates credentials. There is no required `.env` file, Java runtime or message broker.

| Setup | Command from the repository root |
| --- | --- |
| Bundled PostgreSQL | `docker compose up -d --build --wait` |
| External PostgreSQL with `DATABASE_URL` | `docker compose -f compose.app.yml up -d --build --wait` |
| Bundled PostgreSQL and Kafka | `docker compose -f docker-compose.yml -f compose.kafka.yml up -d --build --wait` |
| External PostgreSQL and bundled Kafka | `docker compose -f compose.app.yml -f compose.kafka.yml up -d --build --wait` |

For an existing Kafka cluster, set `KAFKA_BOOTSTRAP_SERVERS` in `.env` and use either PostgreSQL command without the Kafka file. See [configuration examples](.env.example) and [backups, upgrades and TLS](DEPLOYMENT.md).

## Development

- [Backend](workly-backend/) uses Go, pgx, bcrypt, JWT and franz-go. Run `go test ./...` and `go vet ./...` from that folder.
- [Frontend](workly-frontend/README.md) uses Next.js, React and TypeScript.
- [Swagger UI](http://localhost:3000/swagger-ui/) and the [OpenAPI definition](workly-backend/openapi.json) cover the HTTP API.
- Run `python3 tests/smoke.py http://127.0.0.1:3000` on a **disposable test instance**. It creates test accounts and projects, exercises all 61 API operations, and checks permissions, token rotation and transaction rollback. Some test data remains. See [the testing guide](tests/README.md) for isolated setup, the 20-account collaboration check and the Chromium suite.

## License

Workly is distributed under the [MIT License](LICENSE). Third-party dependencies and fonts retain their own licenses.
