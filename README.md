<h1 align="center">Workly</h1>

<p align="center"><strong>Open-source project management you can run on your own server.</strong></p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="docs/guide.md">Team guide</a> ·
  <a href="DEPLOYMENT.md">Self-hosting</a> ·
  <a href="docs/operations.md">Administration</a> ·
  <a href="LICENSE">MIT license</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/hero-dark.png">
  <img alt="Workly board for a website launch. Five teammates track 13 issues across To Do, In Progress, In Review and Done." src="docs/images/hero.png" width="100%">
</picture>

Workly gives small teams a shared place to plan projects, assign work and track deadlines. Move a card across the board, see how it affects a milestone, and check who has room to take on the next task.

One Docker Compose command starts the Go API, Next.js web app and PostgreSQL 16. The default installation needs **no external API keys, mail server or message broker**.

## Quick start

Install Git and Docker with Compose v2.24 or newer. The first build needs internet access.

```sh
git clone https://github.com/sagarjcoder/workly.git
cd workly
docker compose up -d --build --wait
```

> [!IMPORTANT]
> Port 3000 listens on all interfaces by default. For local use, prefix the last command with `WORKLY_BIND=127.0.0.1`. On a VM, restrict network access and use [HTTPS or an SSH tunnel](DEPLOYMENT.md#first-run) before entering the operator key.

Open [localhost:3000/setup](http://localhost:3000/setup). In the Workly directory on your server, retrieve the private operator key.

```sh
docker compose exec backend cat /var/lib/workly/setup-key
```

1. Paste the key into the setup page. Keep it out of screenshots, recordings and support requests.
2. Choose bundled PostgreSQL or connect an existing database. Set the address your team will use. **The database choice locks after setup.**
3. Skip optional connectors or test your own SMTP server and Kafka broker. Create the first workspace owner. New installations default to invite-only.
4. Sign in and create a project. Choose **Demo · populated board** to try Workly with sample issues, or start with an empty board.

Already running Workly? [Back up your data and follow the upgrade guide](DEPLOYMENT.md#backups-and-upgrades) before rebuilding.

## From the first issue to launch

| [Plan the release](docs/images/plan.png) | [Check the workload](docs/images/reports.png) |
| :--- | :--- |
| [![Timeline showing tasks leading up to design sign-off and public launch](docs/images/plan.png)](docs/images/plan.png) | [![Project dashboard showing work by teammate and progress by status](docs/images/reports.png)](docs/images/reports.png) |
| Set start dates, connect issues to milestones and see where tasks overlap. Switch to the calendar for upcoming deadlines. | See open issues, story points and overdue work. Save your preferred widgets and filters for the next team check-in. |

- **Organize work.** Customize [board columns](docs/images/board.png), plan sprints, estimate effort and edit issues in bulk. Import a CSV with a preview or export active issues.
- **Keep context with the task.** Add assignees, subtasks, blockers, custom fields, files, time entries and comments. Mention a teammate to bring them into the discussion.
- **Automate follow-up.** Reuse templates, schedule recurring tasks and send deadline reminders to the Workly inbox. A linked merge can close an issue automatically.
- **Manage access.** Invite people by link or email, grant project access and transfer workspace ownership. Each teammate can see their assignments across projects in **My work**.

[Follow the sample project walkthrough →](docs/guide.md)

## Self-hosting options

For a team of 10–20 people with light usage, start with the default stack. **2 GB RAM is a runtime sizing target.** Building images can require more memory. Allow space for attachments and backups, and [measure usage on your own VM](DEPLOYMENT.md#capacity).

| Deployment | Command from the repository root |
| --- | --- |
| Bundled PostgreSQL | `docker compose up -d --build --wait` |
| External PostgreSQL | `docker compose -f compose.app.yml up -d --build --wait` |
| Bundled PostgreSQL and Redis | `docker compose -f docker-compose.yml -f compose.redis.yml up -d --build --wait` |
| Bundled PostgreSQL and Kafka | `docker compose -f docker-compose.yml -f compose.kafka.yml up -d --build --wait` |
| External PostgreSQL and bundled Kafka | `docker compose -f compose.app.yml -f compose.kafka.yml up -d --build --wait` |

Use the same Compose files and project name for later commands. For an existing database or broker, see [configuration examples](.env.example) and the [deployment guide](DEPLOYMENT.md).

### Server administration

Use your operator key at `/admin` to review resource usage and audit history, set branding and upload limits, and schedule or download backups for bundled PostgreSQL. Keep an off-site copy and [test a restore](DEPLOYMENT.md#manual-recovery-and-upgrades). Back up server settings separately. For external PostgreSQL, use your database provider’s backup facilities.

Reopen `/setup` to manage mail, Kafka, the public address and registration. [Optional connections](docs/operations.md#optional-connections) include Redis, LDAPS, GitHub or GitLab repository events and outgoing webhooks.

## Development and community

- [Go API](workly-backend/) · [Next.js frontend](workly-frontend/README.md) · [OpenAPI definition](workly-backend/openapi.json) · [Local Swagger UI](http://localhost:3000/swagger-ui/)
- [Testing guide](tests/README.md) covers an isolated installation, email delivery, 20-account collaboration, browser workflows and server administration. Run the suites only against disposable data.
- [Contributing](CONTRIBUTING.md) · [Roadmap](ROADMAP.md) · [Changelog](CHANGELOG.md) · [Report an issue](https://github.com/sagarjcoder/workly/issues/new/choose) · [Report a security concern privately](SECURITY.md)

Workly is distributed under the [MIT License](LICENSE). Third-party dependencies and fonts retain their own licenses.
