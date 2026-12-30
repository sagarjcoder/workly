"""Destructive tests for a disposable loopback stack only. Never use a live deployment."""
from pathlib import Path
from datetime import datetime, timezone
import base64
import os
import secrets
import subprocess
import time

from playwright.sync_api import expect, sync_playwright

project = os.environ.get("WORKLY_QA_PROJECT", "worklyplatformqa")
assert project in ("worklyplatformqa", "worklyserverqa")
base = "http://127.0.0.1:18420"
key = subprocess.check_output(["docker", "exec", project + "-backend-1", "cat", "/var/lib/workly/setup-key"], text=True).strip()
operator = {"X-Workly-Key": key}


def capture(p, name):
    if os.environ.get("WORKLY_SCREENSHOTS"):
        p.screenshot(path=str(Path(os.environ["WORKLY_SCREENSHOTS"]) / (name + ".png")))


def check(p):
    def post(path, body, headers=None, status=200):
        r = p.request.post(base + path, headers=headers or {}, data=body)
        assert r.status == status, (path, r.status)
        return r.json() if status == 200 else None

    data = dict(name="Morgan Lee", orgName="Harbour Studio",
                email=secrets.token_hex(10)+"@example.test", password=secrets.token_urlsafe(20))
    user = post("/auth/register", data)
    token = user["accessToken"]
    auth = {"Authorization": "Bearer " + token}
    control = "/server/control"
    post(control, {"action":"status"}, auth, 403)
    before = post(control, {"action":"status"}, operator)
    assert before["database"] == "bundled"
    p.goto(base + "/admin")
    p.get_by_label("Operator key").fill(key)
    p.get_by_role("button", name="Unlock dashboard").click()
    expect(p.get_by_text("Server overview")).to_be_visible()
    capture(p, "admin")
    p.get_by_role("button", name="Preferences").click()
    p.get_by_label("Display name").fill("Harbour Studio")
    p.get_by_label("Total attachment limit").fill("1")
    p.get_by_role("button", name="Save preferences").click()
    expect(p.get_by_text("Preferences saved")).to_be_visible()
    assert p.request.get(base + "/server/brand").json()["brand"] == "Harbour Studio"
    p.get_by_role("button", name="Backups", exact=True).click()
    with p.expect_response(lambda r: control in r.url and r.ok):
        p.get_by_role("button", name="Back up now").click()
    for _ in range(30):
        history = post(control, {"action":"status"}, operator)["history"]
        if history and history[0]["state"] != "Running":
            break
        time.sleep(1)
    assert history[0]["state"] == "Ready", history[0]
    archive = p.request.post(base + control, headers=operator, data=dict(action="download", id=history[0]["id"]))
    assert archive.ok and archive.body().startswith(b"PGDMP")
    print("Operator access, branding, backup creation and download passed", flush=True)
    org = "/orgs/" + str(user["organizationId"])
    pr = post(org + "/projects", dict(name="Spring launch", template="demo"), auth)
    root = org + "/projects/" + str(pr["id"])
    today = datetime.now(timezone.utc).date().isoformat()
    path = root + "/issues"
    items = p.request.get(base + path, headers=auth).json()
    assert len(items) == 6
    too_large = base64.b64encode(b"x" * (1048576 + 1)).decode()
    post(path + "/" + str(items[0]["id"]) + "/files", {"name":"large.txt", "content":too_large}, auth, 409)
    post(control, dict(action="save", brand=before["brand"], logo=before["logo"], quotaMB=before["quotaMb"],
                       backupHour=before["backupHour"], retention=before["retention"]), operator)
    print("Upload quota enforced")
    post(root + "/planning", dict(category="rule", name="Upcoming deadline", detail="due:notify assignees"), auth)
    post(root + "/planning", dict(category="release", name="Launch day", target=today), auth)
    p.add_init_script("localStorage.accessToken = '" + token + "'")
    for view in ["reports", "plan", "board"]:
        p.goto(base + "/app" + root + "/" + view)
        p.wait_for_load_state("networkidle")
        if view == "plan":
            p.get_by_role("button", name="Timeline").click()
        capture(p, view)
    p.set_viewport_size({"width":390,"height":844})
    for view in ["reports", "plan", "board"]:
        p.goto(base + "/app" + root + "/" + view)
        p.wait_for_load_state("networkidle")
        assert p.evaluate("document.documentElement.scrollWidth <= innerWidth"), view
        capture(p, view + "-mobile")
    print("Mobile widths passed")

    task = post(path, dict(title="Weekly briefing", columnId=items[-1]["columnId"], assigneeId=user["userId"],
                           repeatEvery="week", nextRun=today, dueDate=today), auth)
    for _ in range(28):
        result = p.request.get(base + path, headers=auth).json()
        if len(result) == 8:
            break
        time.sleep(1)
    assert len(result) == 8, len(result)
    notices = p.request.get(base + "/notifications", headers=auth).json()["content"]
    assert any("Upcoming deadline" in n["message"] for n in notices), notices
    assert next(i["nextRun"] for i in result if i["id"] == task["id"]) > today
    print("Recurring issue and due reminders passed", flush=True)


with sync_playwright() as pw:
    browser = pw.chromium.launch()
    try:
        check(browser.new_page(viewport={"width":1440, "height":960}))
    finally:
        browser.close()
