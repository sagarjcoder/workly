# Testing Workly

Run these commands from the repository root, in a checkout without a production `.env`. Use a fresh Compose project and an unused port. Unset any external database or Kafka variables first. Both suites create accounts and change data. Never point them at a live team instance.

## Local deployment

```sh
export WORKLY_BIND=127.0.0.1 WORKLY_PORT=18420 WORKLY_SETUP=off
export WORKLY_TEST_URL=http://127.0.0.1:18420
docker compose -p workly-test up -d --build --wait
python3 tests/smoke.py "$WORKLY_TEST_URL" --team
```

The Python standard library suite checks the non-mail operations in the running OpenAPI definition and the disabled-mail responses, including token rotation, access restrictions and transaction rollback. The optional `--team` run creates 20 accounts in one project, then checks concurrent card creation, moves, ordering and comments. It is a correctness check, not a capacity benchmark.

## Browser tests

Use Python 3.11 or newer and Playwright with Chromium.

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install playwright
python -m playwright install chromium
python tests/browser.py
```

To repeat one workflow, run `python tests/browser.py Workly.test_board_order`. The browser suite covers public links, registration, login and logout, invitations, navigation and themes, organization and project administration, permissions, mobile layout, issue creation and editing, board ordering and filters, sprint progress, labels, subtasks, comments, notifications, the My work page and bulk edits with undo. It also checks links shared before the redesign, workspace search, profile changes, sprint and label edits, list sorting and rapid changes on a slow connection. It fails on unexpected HTTP errors or uncaught page exceptions.

To check Kafka, run `docker compose -p workly-test -f docker-compose.yml -f compose.kafka.yml up -d --wait` and repeat the tests. Check delivery with `docker compose -p workly-test exec postgres psql -U postgres -d workly -c "select status, count(*) from outbox_events group by status"`. Allow a few seconds for the publisher to finish.

## First-run setup and connectors

Run these tests separately on empty test volumes after installing Playwright. Use a checkout without an active `.env`. The test SMTP sink writes to its own container only.

```sh
unset WORKLY_SETUP
export WORKLY_BIND=127.0.0.1
WORKLY_PORT=18430 docker compose -p worklytestvm up -d --build --wait
docker run -d --rm --name workly-test-relay --network worklytestvm_default -v "$PWD/tests/relay.cjs:/tmp/relay.cjs:ro" --entrypoint node worklytestvm-frontend /tmp/relay.cjs
python tests/installation.py
docker stop workly-test-relay
docker compose -p worklytestvm down --volumes
```

Run `tests/connectors.py` on two fresh, disposable Compose projects. It checks the narrow setup layout and verifies that Workly publishes an event through Kafka. The app-only project connects to the private PostgreSQL database and Kafka broker in `worklyserverqa`. Free port 18420 before starting.

```sh
export WORKLY_BIND=127.0.0.1
WORKLY_SETUP=off WORKLY_PORT=18420 docker compose -p worklyserverqa up -d --build --wait
docker compose -p worklyserverqa -f docker-compose.yml -f compose.kafka.yml up -d --wait kafka
docker exec worklyserverqa-postgres-1 createdb -U postgres connector
WORKLY_SETUP=auto WORKLY_PORT=18432 docker compose -p worklyconnectorqa -f compose.app.yml -f tests/connectors.yml up -d --no-build --wait
python tests/connectors.py
```

Remove the disposable `worklyconnectorqa` project first using both Compose files. Then remove `worklyserverqa` including its Kafka overlay.

## Planning, operators and events

The browser suite checks project settings, scheduling, issue templates, collaborator assignment, calendar and timeline, personal dashboards and private views. For the following additional checks, stop any other project using port 18420 first. Run in a clean checkout without a `.env` or production connector environment variables.

```sh
export WORKLY_BIND=127.0.0.1 WORKLY_PORT=18420 WORKLY_SETUP=off
docker compose -p worklyplatformqa -f docker-compose.yml -f compose.redis.yml up -d --build --wait
python tests/smoke.py http://127.0.0.1:18420 --team
python tests/server_admin.py
docker exec worklyplatformqa-redis-1 redis-cli info stats | grep keyspace
python tests/events.py
docker compose -p worklyplatformqa -f docker-compose.yml -f compose.redis.yml down --volumes
```

The operator test changes preferences, enforces an upload quota, creates and downloads a snapshot, and checks scheduled work. Set `WORKLY_SCREENSHOTS` to an empty directory to capture example screens. Use disposable data only. The event test reconfigures the test API and runs a private HTTP receiver. It checks signed deliveries, rejected signatures, deduplication, GitHub merges and GitLab commit links. It restores the default backend without Redis. Do not run other suites against this stack during the event test.

To measure the small VM target, run on a dedicated 2 GB Linux VM, leave Kafka and Redis off, and record `docker stats --no-stream`, cgroup memory peaks, restarts and disk use before and after the team test and a backup. Test a restore into a fresh, isolated database before assessing production capacity.

## Cleanup

This removes **all data and generated credentials for the workly-test project**. Only run it for the disposable project above.

```sh
docker compose -p workly-test -f docker-compose.yml -f compose.kafka.yml down --volumes
```
