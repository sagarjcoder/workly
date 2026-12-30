"""Run only with the disposable worklytestvm stack and tests/relay.cjs."""
from pathlib import Path
import os
import re
import secrets
import subprocess
import time

from playwright.sync_api import expect, sync_playwright

BASE = "http://127.0.0.1:18430"
OWNER = "owner@example.test"
PASSWORD = secrets.token_urlsafe(20)
key = subprocess.check_output(["docker", "exec", "worklytestvm-backend-1", "cat",
                               "/var/lib/workly/setup-key"], text=True).strip()


def latest_code(previous=None):
    for _ in range(35):
        mail = subprocess.check_output(["docker", "exec", "workly-test-relay", "cat", "/tmp/mail"], text=True)
        codes = re.findall(r"^[a-f0-9]{12}$", mail, re.M)
        if codes and codes[-1] != previous:
            return codes[-1]
        time.sleep(0.4)
    raise AssertionError("Expected mail was not delivered")


def step(p):
    p.locator("#next").click()


def install(p):
    p.goto(BASE)
    expect(p.get_by_role("heading", name="Set up your server")).to_be_visible()
    p.locator("#key").fill("incorrect")
    step(p)
    expect(p.locator("#message")).to_contain_text("Check the operator key")
    p.locator("#key").fill(key)
    step(p)
    p.locator("#db").select_option("custom")
    p.locator("#dsn").fill("postgresql://guest:wrong@postgres:5432/workly?sslmode=disable")
    step(p)
    expect(p.locator("#message")).to_contain_text("PostgreSQL check failed")
    p.locator("#db").select_option("local")
    step(p)
    p.locator("#mail").select_option("on")
    p.locator("#security").select_option("relay")
    for field, value in {"host": "workly-test-relay", "port": "2525",
                         "from": "workly@example.test", "recipient": OWNER}.items():
        p.locator("#" + field).fill(value)
    p.get_by_text("Send test email").click()
    expect(p.locator("#message")).to_contain_text("Test message accepted", timeout=12000)
    if os.getenv("WORKLY_CAPTURE"):
        p.screenshot(path=os.getenv("WORKLY_CAPTURE"), full_page=True)
    step(p)
    expect(p.locator("#policy")).to_have_value("invite")
    if os.getenv("PREFLIGHT"):
        return
    for field, value in {"workspace": "Launch", "owner": "Owner", "email": OWNER, "password": PASSWORD}.items():
        p.locator("#" + field).fill(value)
    step(p)
    expect(p.locator("#finished")).to_have_text("Your server is ready", timeout=25000)
    step(p)
    p.wait_for_url("**/login")
    print("First-run wizard and SMTP passed")


def check(p):
    def post(path, data, token=None, status=200):
        headers = {"Authorization": "Bearer " + token} if token else {}
        resp = p.request.post(BASE + path, data=data, headers=headers)
        assert resp.status == status, (path, resp.status)
        return resp.json() if resp.body() else None

    assert p.request.get(BASE + "/auth/options").json() == {"registration": "invite", "email": True}
    login = post("/auth/login", dict(email=OWNER, password=PASSWORD))
    token = login["accessToken"]
    org = p.request.get(BASE + "/orgs", headers={"Authorization": "Bearer " + token}).json()[0]
    child = "employee@example.test"
    data = dict(email=child, name="Employee", password=PASSWORD, orgName="Team")
    post("/auth/register", data, status=403)
    post("/user", data, token, 403)
    invite = post(f"/orgs/{org['id']}/invites", {"email": child}, token)
    post("/auth/register", dict(**data, invite=invite["token"]), status=400)
    p.goto(BASE + "/invite/" + invite["token"])
    p.locator("a[href^='/register']").click()
    for field, value in {"name": "Employee", "company": "Lab", "email": child, "password": PASSWORD}.items():
        p.locator("#" + field).fill(value)
    p.get_by_text("Send verification code").click()
    code = latest_code()
    p.get_by_label("Verification code").fill(code)
    p.get_by_text("Create account", exact=True).click()
    p.get_by_text("Accept invitation", exact=True).click()
    p.wait_for_url("**/app/orgs/" + str(org["id"]))
    print("Invite-only registration and verification passed")
    p.goto(BASE + "/recover")
    p.get_by_label("Email", exact=True).fill(OWNER)
    p.get_by_text("Send reset code").click()
    code = latest_code(code)
    p.get_by_label("Reset code").fill(code)
    new = secrets.token_urlsafe(22)
    p.locator("#password").fill(new)
    p.get_by_text("Save password").click()
    expect(p.get_by_text("Password updated")).to_be_visible()
    post("/auth/reset", dict(email=OWNER, password=PASSWORD, code=code), status=400)
    assert p.request.get(BASE + "/user", headers={"Authorization": "Bearer " + token}).status == 401
    post("/auth/login", dict(email=OWNER, password=PASSWORD), status=401)
    login = post("/auth/login", dict(email=OWNER, password=new))
    post("/user/logout-all", {}, login["accessToken"])
    post("/auth/refresh", {}, status=401)
    result = p.request.post(BASE + "/setup?action=unlock", headers={"X-Workly-Key": key}, data={}).json()
    assert result["first"] is False and result["mail"] is True
    assert "Password" not in str(result) and "workly-test-relay" not in str(result)
    print("Password recovery, code reuse protection and session revocation passed")


if __name__ == "__main__":
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        page = browser.new_page()
        page.set_default_timeout(10000)
        install(page)
        if not os.getenv("PREFLIGHT"):
            check(page)
        browser.close()
