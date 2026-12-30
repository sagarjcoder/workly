# Deploy and upgrade Workly

## Fresh installation

Run the following from the cloned repository with Docker and Compose v2.24 or newer.

```sh
docker compose up -d --build --wait
```

Use `http://localhost:3000/setup` from the Docker host or an SSH tunnel. Use HTTPS for remote connections. The first build downloads base images, Go modules and npm packages. No local Java, Go, Node.js or PostgreSQL installation is required.

Only the Go service publishes a port. It handles API routes directly and forwards web pages to the internal Next.js service. Browser requests, including refresh cookies, stay on the same origin. The `init` container generates random secrets once and exits successfully. PostgreSQL, the frontend and the backend keep running.

- `docker compose ps` shows service health. `docker compose logs --tail=100 backend frontend postgres` shows startup errors.
- `docker compose down` stops the deployment and keeps named volumes. **Do not use `down -v` on live data.** Keep the same Compose project name so Docker finds the same volumes.
- `docker compose up -d --build --wait` applies code or environment changes. Use the same `-f` options on every command if you selected a different stack.
- The server exposes `/health`, `/swagger-ui/` and `/v3/api-docs`. The internal listener at `backend:8081` serves `/actuator/health`, `/actuator/info`, `/actuator/metrics` and `/actuator/prometheus`. Metrics reflect the Go runtime and PostgreSQL pool. JVM diagnostics and environment dumps are retired.

## First run

The app redirects to `/setup` on a new deployment. A successful Compose health check means the service is reachable. `/health` reports `SETUP` until initialization finishes and `UP` when the app and database are ready.

1. Keep port 3000 private. For a VM, bind to `127.0.0.1`, run `ssh -L 3000:127.0.0.1:3000 user@vm` on your laptop and open `http://localhost:3000/setup`. Alternatively, use a dedicated HTTPS hostname.
2. Read the operator key on the VM with `docker compose exec backend cat /var/lib/workly/setup-key`. Add the same `-f` and `-p` options used at startup. This key controls the entire instance. Keep it separate from team passwords.
3. Select bundled PostgreSQL or test an external URL. Enter the public application origin, including scheme and port. This origin is used for invitations. HTTPS enables secure refresh cookies.
4. Connect your SMTP server and send a test email, or skip mail. Connect Kafka only if your organization needs events. A successful broker check confirms connectivity. Verify publish and consume permissions with a test invitation.
5. Keep the invitation requirement, close signup, or allow verified signup with SMTP. On a new database, create the first workspace owner with a password of at least 12 characters. Select the existing-users option only for an existing Workly database. Sign in, create a project, invite colleagues and grant project access.

Reopen `/setup` with the operator key to change the public address, mail, Kafka or registration. Saved credentials are never sent back to the browser. Choose **Keep current** to retain a connector. Run `docker compose restart backend` after saving changes to an existing installation. The wizard locks the database after installation. Changing storage needs a planned export and restore.

The `instance` volume contains the operator key and `settings.json`. Saved connector secrets are **plaintext on the server**, protected by file permissions. Limit server and Docker access, use encrypted disks and encrypt off-site backups. To rotate the operator key, run `docker compose exec backend sh -ec 'umask 077; cd /var/lib/workly; head -c 36 /dev/urandom | base64 > key.new; mv key.new setup-key'`. The previous key stops working immediately. Never put a key in a URL, issue or screenshot.

## Team access

New installations default to invitation links tied to the recipient address. Without SMTP, deliver the link privately. Possession of the link and knowledge of the address are sufficient to register. Self-service recovery is unavailable in that mode. Existing users can still change passwords and sign out on all devices from Profile. Closed registration lets existing accounts sign in.

Workly generates single-use signup and reset codes locally. They expire after 15 minutes. Configure a reachable SMTP host with STARTTLS or TLS from connection start, an authorized sender and optional credentials. A private relay without TLS supports anonymous delivery only. The customer supplies the outbound mail server. Workly does not install a mail transfer agent. Queued messages live in PostgreSQL until delivery or five unsuccessful attempts. Check backend logs for failed jobs. Monitor the inbox when testing delivery.

For a reverse proxy on the same machine, put the following in `.env`, point your HTTPS proxy at `http://127.0.0.1:3000` and preserve the request host. Route the entire origin, including `/auth`, `/orgs` and `/config`, to Workly. Use a dedicated hostname.

```dotenv
WORKLY_BIND=127.0.0.1
WORKLY_PORT=3000
COOKIE_SECURE=true
```

Use secure cookies only over HTTPS. Leave `API_BASE_URL` unset for the bundled web app. If you host the UI separately, set that variable to the browser-facing API origin and `CORS_ORIGIN` to the exact UI origin. For cross-site cookies use `COOKIE_SAME_SITE=None` and `COOKIE_SECURE=true`. Restrict the permissions of `.env` and keep it out of Git.

## External PostgreSQL

Create an empty database or use a tested copy of the current Workly database. The application role needs to create the baseline tables and indexes and read and write data. Use PostgreSQL 16 for parity with the bundled database. Enter the URL on the database page, or set it in `.env` before installation. The wizard accepts a URL with a user, a database and only `sslmode=verify-full` or `sslmode=disable`. Reserve the latter for isolated private networks. Compose-managed connections are locked in setup.

```dotenv
DATABASE_URL='postgresql://workly:ENCODED_PASSWORD@db.example.org:5432/workly?sslmode=verify-full'
```

Percent-encode special characters in URL credentials. You can also put `DB_USERNAME` and `DB_PASSWORD` in separate variables. They override credentials in the URL. The legacy `DB_URL=jdbc:postgresql://host:5432/workly` form is accepted with separate credentials. Translate any driver-specific parameters to pgx options. Use a host reachable from Docker. Inside a container `localhost` points to that container.

```sh
docker compose -f compose.app.yml up -d --build --wait
```

This omits the local PostgreSQL service. The default file also honors an external URL but still starts its own unused PostgreSQL container. To switch databases, back up and transfer the data first. Changing the URL alone does not copy records. A URL saved by the wizard takes precedence over environment variables. If it becomes unreachable, repair the database first. To rotate saved credentials offline, stop the backend. Use `docker compose run --rm --no-deps --entrypoint sh backend` and edit `/var/lib/workly/settings.json` inside the container. Keep mode 0600 and the existing JSON keys. Restart and check health. Never delete the instance volume to reset a connection.

## Optional Kafka

Workly creates notifications in the same PostgreSQL transaction as each comment or invitation. No Kafka service is needed for normal use. When enabled, Workly also writes an outbox event and publishes it asynchronously. The consumer checks existing notifications before handling a replay. Disable consumption with `KAFKA_CONSUME=false` for a producer-only broker account.

For a private single-node KRaft broker, add the overlay to either base file.

```sh
docker compose -f docker-compose.yml -f compose.kafka.yml up -d --build --wait
```

For a managed cluster, omit the overlay and set these values in `.env`. Use a dedicated topic for each deployment. Pre-create it if broker-side automatic topic creation is disabled. Grant write and, when consuming, read and consumer group permissions.

```dotenv
KAFKA_BOOTSTRAP_SERVERS=broker1.example.org:9092,broker2.example.org:9092
KAFKA_TOPIC_ORG_EVENTS=workly.events
KAFKA_SECURITY_PROTOCOL=SASL_SSL
KAFKA_SASL_MECHANISM=SCRAM-SHA-512
KAFKA_SASL_USERNAME=workly
KAFKA_SASL_PASSWORD='your-broker-password'
KAFKA_CONSUMER_GROUP_ID=workly-notifications
```

Supported protocols are `PLAINTEXT`, `SSL`, `SASL_SSL` and `SASL_PLAINTEXT`. SASL supports `PLAIN`, `SCRAM-SHA-256` and `SCRAM-SHA-512`. Use TLS for credentials. Replace Java JAAS strings with the username and password settings above. For a private CA, use a PEM file instead of a Java truststore. Mount it read-only with an additional Compose file, for example `compose.ca.yml`.

```yaml
services:
  backend:
    volumes:
      - ./certs/kafka.pem:/certs/kafka.pem:ro
    environment:
      KAFKA_CA_FILE: /certs/kafka.pem
```

Append `-f compose.ca.yml` after the selected base file and before `up`. Keep broker access private. The original `ORG_MEMBER_INVITED` and `ISSUE_COMMENTED` event payloads include personal data, invite tokens and comment contents. Consumers should deduplicate by event type and aggregate ID. Delivery is at least once. Monitor `outbox_events` for `FAILED` rows after the retry limit. Resolve broker errors before returning affected rows to `PENDING` with their attempts reset. Pending legacy rows retain their original topic. With Kafka disabled, existing rows stay in the database and new actions only create in-app notifications.

## Backups and upgrades

### Operator controls

Use [server administration](docs/operations.md) for operator access, branding, quotas, local snapshot retention and the optional Redis, directory and webhook configuration. The default install works without those services. Sign in through a private tunnel or HTTPS.

### Scheduled backups

From a running installation, run `sh scripts/backup.sh /private/backup/path`. Use an absolute path on protected storage outside the checkout. It creates a timestamped private directory, validates the PostgreSQL dump catalog and archives the instance settings, operator key and local `.env` if present. It omits generated JWT and database passwords. A logical restore can generate new ones. For external storage, schedule database backups separately and run `COMPOSE_FILE=compose.app.yml sh scripts/backup.sh /private/backup/path --settings-only`. The script refuses to dump unused local storage.

For a daily backup, add this line to the Docker operator’s crontab, adjust paths and make Docker available on its PATH.

```cron
15 2 * * * cd /opt/workly && sh scripts/backup.sh /srv/private/workly-backups
```

Check failures, monitor free space and rotate snapshots after off-site verification. Retention is operator-managed. To recover on a fresh VM, restore `workly.dump` as below, use a new operator key and select **Keep users from an existing Workly database**. Reconnect services in setup. Alternatively, restore trusted instance files while the backend is stopped and preserve UID 10001. Check that saved URLs point to the intended environment before enabling service. Restored mail and event queues may retry delivery. Isolate test restores from real connectors.

### Manual recovery and upgrades

Back up before upgrades. Startup applies numbered SQL migrations once under a PostgreSQL lock. Check `workly_migrations` for applied versions. The default `WORKLY_SETUP=auto` preserves existing Go installations that already have generated credentials. Their previous open signup remains active until an operator visits `/setup` and saves a policy. To gate an upgrade before the first request, set `WORKLY_SETUP=required` and select existing users. Saved settings win over setup mode. Reserve `WORKLY_SETUP=off` for isolated tests.

For bundled PostgreSQL, take a logical backup to protected storage outside the checkout and verify that it restores to an empty test database. For managed PostgreSQL, use your provider’s backup and restore facilities.

```sh
docker compose exec -T postgres pg_dump -U postgres -d workly -Fc > workly.dump
```

Keep the `psql-db` data volume and the `credentials` volume together. The latter holds the generated PostgreSQL password and JWT signing key. Protect both. A logical restore to a new deployment can use new credentials. For a pre-initialization restore, start only `postgres` and wait for it to become healthy, then run the following against the empty database before starting the app.

```sh
docker compose up -d --wait postgres
docker compose exec -T postgres pg_restore -U postgres -d workly --no-owner --no-acl --exit-on-error < workly.dump
docker compose up -d --build --wait
```

### From the Java release

1. Stop writes, take a verified backup and record the current Compose project name, database credentials and broker configuration. Let pending Kafka events drain if possible. Stop the old stack using the old Compose file. Keep the old volumes.
2. Test on a restored copy first. The Go baseline matches the PostgreSQL schema produced by Java commit `48c41ce`. Startup runs [schema.sql](workly-backend/schema.sql) under a transaction lock. It creates missing tables and indexes without replacing existing tables. It cannot infer arbitrary schema changes from older forks.
3. To reuse the old bundled `psql-db` volume, use the same project name and set `DB_PASSWORD` to the actual existing password. An initialized PostgreSQL volume keeps its original password. Rotate any public default password on the server and update `.env` to match. For an external database, use `compose.app.yml` and its URL instead.
4. Keep a previously private random `JWT_SECRET` of at least 32 bytes to preserve signed access tokens. Remove the sample `CHANGE_ME...` value and let Workly generate a new secret if the old one was public. Existing bcrypt passwords and stored refresh tokens remain usable. Remove old localhost API overrides. Replace Java Kafka settings as described above. The optional KRaft broker uses a separate volume and does not import ZooKeeper broker logs.
5. Start the selected stack and check login, organization membership, a board, an issue and notifications. Run the automated smoke suite only against a disposable copy. If rollback is needed, stop the new deployment, restore the verified pre-upgrade backup and start the previous release with its original configuration.

## Capacity

For light use by about 20 employees, target 2 GB RAM with Docker on a dedicated Linux VM. Start with 20 GB of free disk and adjust to attachment volume and backup retention. Leave Kafka off or connect an external broker. The 2 GB target applies to running Workly. Docker may need additional memory while building Next.js and Go. On a small VM, build the images one at a time with `docker compose build backend && docker compose build frontend`, then run `docker compose up -d --wait`.

Defaults limit the API to 320 MiB, Next.js to 448 MiB and PostgreSQL to 512 MiB. Their combined ceiling is 1,280 MiB. Docker, the OS, a reverse proxy and filesystem cache need additional space. The API uses eight database connections. Docker keeps up to three 10 MB log files per long-running default service. Check `docker stats`, disk space and `docker compose ps` with your team’s data. Increase memory limits in `.env` as needed. These are sizing targets, not concurrency guarantees.

Files up to 3 MiB live in PostgreSQL and are included in database backups. CSV exports cover active issues and total minutes. Imports create up to 500 issues per 1 MiB file and do not restore history, files or time entries. Use a database dump for full recovery. Visible workspaces check for project changes every five seconds.

The default runs a single app stack and a single database. Measure memory, CPU, disk and database connection usage under your workload. For higher availability use managed infrastructure, backups with restore testing and a deployment plan appropriate to your organization. A single VM remains a single point of failure.
