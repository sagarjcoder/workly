# Operating Workly

After setup, open `/admin` over HTTPS or a private tunnel. Read the operator key locally from the same Compose project.

```sh
docker compose exec backend cat /var/lib/workly/setup-key
```

Anyone with this key can download database backups. Use **Lock** when done. The key is held in page memory. Keep it out of support requests, logs and videos. Restrict access to `/admin`, `/server/control` and `/setup` at the reverse proxy. [Deployment and recovery](../DEPLOYMENT.md) covers rotation and backups.

## Server dashboard

- **Overview** shows active sessions by user, project and issue counts, API memory, PostgreSQL usage, pending mail and failed webhook deliveries. Configured services may be offline. Test PostgreSQL, SMTP and Kafka through `/setup`. Installed servers keep their database selection.
- **Preferences** controls the public brand, PNG logo (up to 512 × 512 and 128 KiB) and total attachment limit in MiB. Zero removes the total cap. The per-file limit is 3 MiB. Reducing a quota preserves existing files.
- **Backups** creates a PostgreSQL custom archive on demand or once during the selected UTC hour while the API is running. After a successful run, Workly keeps the latest 1–90 ready archives in the snapshots volume. It verifies the catalog with `pg_restore --list`. Download a copy to protected off-site storage and test a full restore periodically.
- **Audit log** lists the latest 100 entries for workspace changes, automation and operator preference changes. Plan for log growth. Operators with database access can modify stored records.
- **Check for updates** contacts the public GitHub release endpoint on demand. It displays the latest published tag. Set `WORKLY_VERSION` to identify a custom build. Back up before applying an upgrade manually.

The dashboard backs up bundled PostgreSQL only. Archives include issues and uploads. They exclude snapshot history, refresh sessions, email codes and pending mail. Protect instance settings, operator key and `.env` separately with [the backup script](../DEPLOYMENT.md#scheduled-backups). For managed PostgreSQL, use the database provider’s facilities. Restore into an empty database with network access to live connectors blocked until you review queued events.

## Optional connections

Set only the desired variables in a private `.env` using [the example](../.env.example). Re-run your original Compose command with the same project and files to recreate the backend after environment changes. Omit these variables for a local installation. Each project ID is the number after `/projects/` in its address.

### Redis

```sh
docker compose -f docker-compose.yml -f compose.redis.yml up -d --build --wait
```

The overlay adds a private, ephemeral cache with a 128 MiB container limit. Alternatively set `WORKLY_REDIS_URL` and omit the overlay. Treat cache access like database access. Unfiltered issue lists are cached for up to 45 seconds per project revision after access checks. PostgreSQL serves requests when Redis is unavailable. On small machines start with the default stack.

### Directory sign-in

Set `WORKLY_LDAPS_URL` and `WORKLY_LDAPS_DOMAIN`. Workly connects using TLS and checks the server certificate. The default bind name is the existing Workly account email. For a directory using distinguished names, supply `WORKLY_LDAPS_BIND` with an `{email}` placeholder. Invite employees first. Directory sign-in is optional and local passwords remain active. Removing a directory account does not revoke local access or existing sessions.

### Repository events

1. Choose `WORKLY_GIT_PROVIDER=github` or `gitlab` and set `WORKLY_GIT_PROJECT` to one project ID.
2. Generate a private shared secret with `openssl rand -hex 32` and set `WORKLY_GIT_SECRET`. Use a separate secret for each installation.
3. In a trusted repository configure a JSON webhook to `https://your-workly-host/hooks/git` with the same secret. Select push and pull request or merge request events. Workly checks the GitHub signature or GitLab token.
4. Include an issue reference such as `WRK-42` in a commit message or change title. Workly links HTTPS changes for active issues in the selected project. To close issues after merge, add a project rule and ensure the board has a Done column.

Anyone controlling an authorized repository can trigger configured rules. Keep automatic closure off for untrusted repositories.

### Outgoing events

Set `WORKLY_WEBHOOK_PROJECT` and `WORKLY_WEBHOOK_URL` to send issue data to one trusted HTTPS endpoint. The payload includes `event`, `project`, `issue`, `title` and `status`. Events cover creation, completion, highest priority and merges. For receivers that accept a JSON `text` field, select `WORKLY_WEBHOOK_FORMAT=slack` or `teams`. Provider-specific endpoints may require an adapter. Keep webhook URLs private.

For your own receiver, generate a separate `WORKLY_WEBHOOK_SECRET`. Check `X-Workly-Signature` against `sha256=` followed by the lowercase hexadecimal HMAC-SHA256 of the raw body. Deduplicate `X-Workly-Delivery` and return a 2xx response. Delivery retries up to five attempts, at least 90 seconds apart. Check pending deliveries before changing destinations. The private HTTP override is for isolated local tests only.
