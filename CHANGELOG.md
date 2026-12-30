# Changelog

## Unreleased · 0.3.0-dev

- Plan work with calendars, timelines, milestones, releases and reusable project and issue templates.
- Add collaborators, typed custom fields, saved filters and personal reporting dashboards.
- Schedule recurring issues and automate project notifications, prioritization and merged changes.
- Configure optional GitHub or GitLab events, outgoing webhooks, LDAPS and Redis.
- Use the operator dashboard to see resource usage, configure branding and attachment limits, review recent activity, check for releases and manage local database backups.

### Upgrade notes

Back up your database and server settings first. Startup applies migration 004. The bundled Compose files add a snapshots volume. The database choice stays locked after setup. New external connections and scheduled backups are disabled by default. See [deployment](DEPLOYMENT.md) for recovery instructions.
