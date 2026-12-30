"""App-only Docker Compose setup using the private services from tests/README.md."""
import secrets
import subprocess
import time
from urllib.parse import quote

from playwright.sync_api import expect, sync_playwright

BASE = "http://127.0.0.1:18432"


def container(name, *args):
    return subprocess.check_output(["docker", "exec", name, *args], text=True).strip()


def check(p):
    db = "worklyserverqa-postgres-1"
    key = container("worklyconnectorqa-backend-1", "cat", "/var/lib/workly/setup-key")
    password = quote(container(db, "cat", "/run/workly/postgres"), safe="")
    credentials = {"email": "admin@example.test", "password": secrets.token_urlsafe(24)}
    p.goto(BASE)
    p.locator("#key").fill(key)
    step = p.locator("#next")
    step.click()
    p.locator("#dsn").fill(f"postgresql://postgres:{password}@postgres:5432/connector?sslmode=disable")
    step.click()
    p.locator("#broker").select_option("on")
    p.locator("#servers").fill("kafka:9092")
    p.locator("#topic").fill("workly.connector.test")
    p.locator("#protocol").select_option("PLAINTEXT")
    p.get_by_text("Test broker").click()
    expect(p.locator("#message")).to_contain_text("broker responded", timeout=40000)
    step.click()
    for field, value in dict(**credentials, workspace="Sample", owner="Administrator").items():
        p.locator("#" + field).fill(value)
    step.click()
    expect(p.locator("#finished")).to_have_text("Your server is ready", timeout=40000)
    step.click()
    p.wait_for_url("**/login")
    token = p.request.post(BASE + "/auth/login", data=credentials).json()["accessToken"]
    headers = {"Authorization": "Bearer " + token}
    org = p.request.get(BASE + "/orgs", headers=headers).json()[0]
    response = p.request.post(f"{BASE}/orgs/{org['id']}/invites", headers=headers,
                              data={"email": "invitee@example.test"})
    assert response.ok
    for _ in range(30):
        status = container(db, "psql", "-U", "postgres", "-d", "connector", "-Atc",
                           "select status from outbox_events where topic='workly.connector.test'")
        if status == "PUBLISHED":
            print("Custom PostgreSQL, broker check, owner login and Kafka publication passed")
            return
        time.sleep(1)
    raise AssertionError("No published event")


with sync_playwright() as pw:
    browser = pw.chromium.launch()
    try:
        check(browser.new_page(viewport={"width": 390, "height": 844}))
    finally:
        browser.close()
