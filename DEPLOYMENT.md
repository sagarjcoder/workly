# Deploy and upgrade Workly

## Fresh installation

Run the following from the cloned repository with Docker and Compose v2.24 or newer.

```sh
docker compose up -d --build --wait
```

Open `http://localhost:3000` or use the private IP of the server. The first build downloads base images, Go modules and npm packages. No local Java, Go, Node.js or PostgreSQL installation is required.

Only the Go service publishes a port. It handles API routes directly and forwards web pages to the internal Next.js service. Browser requests, including refresh cookies, stay on the same origin. The `init` container generates random secrets once and exits successfully. PostgreSQL, the frontend and the backend keep running.

- `docker compose ps` shows service health. `docker compose logs --tail=100 backend frontend postgres` shows startup errors.
- `docker compose down` stops the deployment and keeps named volumes. **Do not use `down -v` on live data.** Keep the same Compose project name so Docker finds the same volumes.
- `docker compose up -d --build --wait` applies code or environment changes. Use the same `-f` options on every command if you selected a different stack.
- The server exposes `/health`, `/swagger-ui/` and `/v3/api-docs`. The internal listener at `backend:8081` serves `/actuator/health`, `/actuator/info`, `/actuator/metrics` and `/actuator/prometheus`. Metrics reflect the Go runtime and PostgreSQL pool. JVM diagnostics and environment dumps are retired.

## Team access

The default binds HTTP to all interfaces on port 3000. Restrict access with a private network, VPN or authenticated gateway. **Registration is open.** Workly matches invitations by account email without verifying mailbox ownership. Give access only to trusted people. Invite links and in-app notifications work without an email provider. Send links to the intended colleagues yourself.

For a reverse proxy on the same machine, put the following in `.env`, point your HTTPS proxy at `http://127.0.0.1:3000` and preserve the request host. Route the entire origin, including `/auth`, `/orgs` and `/config`, to Workly. Use a dedicated hostname.

```dotenv
WORKLY_BIND=127.0.0.1
WORKLY_PORT=3000
COOKIE_SECURE=true
```

Use secure cookies only over HTTPS. Leave `API_BASE_URL` unset for the bundled web app. If you host the UI separately, set that variable to the browser-facing API origin and `CORS_ORIGIN` to the exact UI origin. For cross-site cookies use `COOKIE_SAME_SITE=None` and `COOKIE_SECURE=true`. Restrict the permissions of `.env` and keep it out of Git.

## External PostgreSQL

Create an empty database or use a tested copy of the current Workly database. The application role needs to create the baseline tables and indexes and read and write data. Use PostgreSQL 16 for parity with the bundled database. Set this in `.env`, replacing the example values.

```dotenv
DATABASE_URL='postgresql://workly:ENCODED_PASSWORD@db.example.org:5432/workly?sslmode=verify-full'
```

Percent-encode special characters in URL credentials. You can also put `DB_USERNAME` and `DB_PASSWORD` in separate variables. They override credentials in the URL. The legacy `DB_URL=jdbc:postgresql://host:5432/workly` form is accepted with separate credentials. Translate any driver-specific parameters to pgx options. Use a host reachable from Docker. Inside a container `localhost` points to that container.

```sh
docker compose -f compose.app.yml up -d --build --wait
```

This omits the local PostgreSQL service. The default file also honors an external URL but still starts its own unused PostgreSQL container. To switch databases, back up and transfer the data first. Changing the URL alone does not copy records.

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

The default runs a single app stack and a single database. Measure memory, CPU, disk and database connection usage under your workload. For higher availability use managed infrastructure, backups with restore testing and a deployment plan appropriate to your organization. A single VM remains a single point of failure.
