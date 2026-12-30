"""End-to-end tests. Set WORKLY_TEST_URL to an isolated, disposable deployment."""
import os
import re
import secrets
import unittest
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

BASE = os.environ["WORKLY_TEST_URL"].rstrip("/")
expect.set_options(timeout=10000)


def button(parent, name):
    return parent.get_by_role("button", name=name, exact=True).first


def text(parent, value):
    return parent.get_by_text(value, exact=True).first


def choose(page, trigger, value):
    expect(trigger).to_be_visible()
    trigger.scroll_into_view_if_needed()
    trigger.click()
    page.get_by_role("option", name=value, exact=True).click()


class Workly(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch()

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()

    def setUp(self):
        self.errors = []
        self.page = p = self.browser.new_page(viewport={"width": 1580, "height": 990})
        self.addCleanup(p.context.close)
        p.set_default_timeout(10000)
        p.on("pageerror", lambda e: self.errors.append(str(e)[:120]))
        p.on("response", lambda r: self.errors.append((r.status, urlsplit(r.url).path))
             if r.status >= 400 else None)
        self.password = secrets.token_hex(10) + "Aa1"
        self.email, self.owner = self.register("Owner")
        self.org = "/orgs/" + str(self.owner["organizationId"])
        self.project = self.org + "/projects/" + str(self.api("POST", self.org + "/projects",
                                                           {"name": "Launch"})["id"])
        self.columns = self.api("GET", self.project + "/columns")
        self.todo = self.columns[0]["id"]
        self.issues = self.project + "/issues"

    def tearDown(self):
        self.assertFalse(self.errors)

    def register(self, name):
        email = secrets.token_hex(8) + "@example.test"
        account = self.api("POST", "/auth/register", dict(name=name, email=email,
                          password=self.password, orgName=name + " Team"), public=True)
        return email, account

    def api(self, method, path, data=None, public=False, actor=None):
        headers = {} if public else {"Authorization": "Bearer " + (actor or self.owner)["accessToken"]}
        response = self.page.request.fetch(BASE + path, method=method, data=data, headers=headers)
        self.assertTrue(response.ok, (method, response.status))
        return response.json() if response.body() else None

    def visit(self, path, actor=None):
        token = (actor or self.owner)["accessToken"]
        self.page.add_init_script("localStorage.setItem('accessToken', '" + token + "')")
        self.page.goto(BASE + "/app" + path)
        self.page.locator("header").first.wait_for()

    def issue(self, title="First card", **kwargs):
        return self.api("POST", self.issues, dict(title=title, columnId=self.todo, **kwargs))

    def login(self, email):
        self.page.locator("#email").fill(email)
        self.page.locator("#password").fill(self.password)
        self.page.locator("form button[type=submit]").click()

    def test_invite_login(self):
        p = self.page
        email, _ = self.register("Guest")
        invitation = self.api("POST", self.org + "/invites", dict(email=email))
        p.goto(BASE + "/invite/" + invitation["token"])
        self.login(email)
        button(p, "Accept Invite").click()
        p.wait_for_url("**/app/orgs")
        expect(text(p, "Owner Team")).to_be_visible()

    def test_invite_link_and_revoke(self):
        p = self.page
        self.visit(self.org + "/invites")
        button(p, "Send Invite").click()
        dialog = p.get_by_role("dialog")
        dialog.get_by_placeholder("colleague@example.com").fill("future@example.test")
        button(dialog, "Send Invite").click()
        link = p.get_by_label("Invitation link")
        expect(link).to_have_value(re.compile(r".+/invite/[a-f0-9]+"))
        p.keyboard.press("Escape")
        p.get_by_role("row").filter(has_text="future@example.test").get_by_role("button").click()
        text(p, "Revoke Invite").click()
        button(p.get_by_role("alertdialog"), "Revoke").click()
        expect(text(p, "REVOKED")).to_be_visible()

    def test_notification_pagination(self):
        p = self.page
        email, guest = self.register("Guest")
        for n in range(6):
            org = self.api("POST", "/orgs", {"name": "Org " + str(n)})
            self.api("POST", f"/orgs/{org['id']}/invites", {"email": email})
        self.visit("/invites", guest)
        button(p, "Notifications").click()
        button(p, "Next").click()
        p.get_by_role("dialog").get_by_text("invited to Org 0").click()
        button(p, "Decline").click()
        p.wait_for_url("**/app/orgs")
        self.assertEqual(self.api("GET", "/notifications/unread-count", actor=guest), 5)
        button(p, "Notifications").click()
        button(p, "Mark all read").click()
        expect(p.get_by_role("dialog").get_by_text("New", exact=True)).to_have_count(0)
        self.assertEqual(self.api("GET", "/notifications/unread-count", actor=guest), 0)

    def test_member_permissions(self):
        p = self.page
        email, guest = self.register("Guest")
        invite = self.api("POST", self.org + "/invites", {"email": email})
        self.api("POST", "/invites/" + invite["token"] + "/accept", actor=guest)
        self.api("POST", self.project + "/members", {"userId": guest["userId"]})
        self.visit(self.project, guest)
        p.get_by_role("tab", name="Members").click()
        expect(button(p, "Add member")).to_have_count(0)
        expect(p.get_by_role("tab", name="Settings")).to_have_count(0)
        self.visit(self.org + "/projects", guest)
        expect(text(p, "Launch")).to_be_visible()
        expect(button(p, "Create Project")).to_have_count(0)
        self.visit(self.org + "/settings", guest)
        expect(button(p, "Delete Organization")).to_have_count(0)

    def test_issue_link(self):
        issue = self.issue()
        self.visit(self.issues + "/" + str(issue["id"]))
        self.page.get_by_placeholder("Add a subtask…").fill("Test deep link")
        self.page.keyboard.press("Enter")
        expect(text(self.page, "Test deep link")).to_be_visible()

    def test_issue_unassign(self):
        p = self.page
        issue = self.issue(assigneeId=self.owner["userId"])
        self.visit(self.issues)
        text(p, "First card").click()
        dialog = p.get_by_role("dialog")
        choose(p, dialog.get_by_role("combobox").nth(2), "Unassigned")
        expect(dialog.get_by_role("combobox").nth(2)).to_contain_text("Unassigned")
        self.assertIsNone(self.api("GET", self.issues + "/" + str(issue["id"]))["assigneeId"])

    def test_combined_filters(self):
        self.issue()
        self.issue("Closed item", status="DONE")
        self.visit(self.issues + "?columnId=" + str(self.todo) + "&status=DONE")
        expect(text(self.page, "Closed item")).to_be_visible()
        expect(text(self.page, "First card")).to_have_count(0)

    def test_board_order(self):
        p = self.page
        self.issue()
        self.issue("Second card")
        self.visit(self.project + "/board")
        text(p, "Second card").drag_to(text(p, "First card"))
        cards = p.locator('[draggable="true"]')
        expect(cards.first).to_contain_text("Second card")
        p.reload()
        expect(cards.first).to_contain_text("Second card")
        # The board optimistically moves the card before the PATCH commits.
        with p.expect_response(lambda r: r.request.method == "PATCH" and r.url.endswith("/move")) as move:
            text(p, "Second card").drag_to(text(p, "DONE"))
        self.assertTrue(move.value.ok)
        expect(p.get_by_title("Story points completed")).to_have_count(0)
        expect(cards.first).to_contain_text("First card")
        self.assertEqual(self.api("GET", self.issues + "?status=DONE")[0]["title"], "Second card")

    def test_mobile(self):
        p = self.page
        p.set_viewport_size({"width": 390, "height": 844})
        self.issue()
        self.visit(self.project + "/board")
        text(p, "First card").wait_for()
        self.assertGreater(p.locator("main").bounding_box()["width"], 350)
        text(p, "First card").click()
        self.assertGreater(p.get_by_placeholder("Issue title").bounding_box()["width"], 230)
        p.keyboard.press("Escape")
        button(p, "Open navigation").click()
        p.get_by_role("link", name="Organizations", exact=True).first.click()
        p.wait_for_url("**/app/orgs")

    def test_login_links(self):
        p = self.page
        p.goto(BASE + "/login")
        for path in p.locator("a[href^='/']").evaluate_all("links => links.map(l => l.pathname)"):
            self.assertTrue(p.request.get(BASE + path).ok, path)
        self.login(self.email)
        p.wait_for_url("**/app/orgs")
        p.locator("aside").get_by_text("Owner", exact=True).click()
        text(p, "Log out").click()
        p.wait_for_url("**/login")
        p.goto(BASE + "/app/profile")
        p.wait_for_url("**/login")

    def test_registration_project_and_docs(self):
        p = self.page
        p.goto(BASE + "/register")
        p.locator("#name").fill("Sample Team")
        p.locator("#email").fill(secrets.token_hex(9) + "@example.test")
        p.locator("#company").fill("Team Workly")
        p.locator("#password").fill(self.password)
        with p.expect_response(lambda r: r.url.endswith("/auth/register")) as registered:
            button(p, "Create account").click()
        org = registered.value.json()["organizationId"]
        p.wait_for_url("**/app/orgs**")
        expect(text(p, "Team Workly")).to_be_visible()
        p.goto(BASE + f"/app/orgs/{org}/projects")
        button(p, "Create Project").click()
        p.get_by_placeholder("Website Redesign").fill("Product launch")
        with p.expect_response(lambda r: r.request.method == "POST" and r.url.endswith("/projects")) as project:
            button(p, "Create").click()
        pid = project.value.json()["id"]
        p.wait_for_url(f"**/projects/{pid}**")
        p.goto(BASE + f"/app/orgs/{org}/projects/{pid}/board")
        text(p, "Add issue").click()
        p.get_by_placeholder("Issue title").fill("Verify launch")
        button(p.get_by_role("dialog"), "Create Issue").click()
        expect(text(p, "Verify launch")).to_be_visible()
        p.reload()
        expect(text(p, "Verify launch")).to_be_visible()
        p.goto(BASE + "/swagger-ui/")
        expect(p.get_by_text("Workly API").first).to_be_visible()

    def test_organization(self):
        p = self.page
        self.visit("/orgs")
        button(p, "Create Organization").click()
        p.get_by_placeholder("Acme Inc").fill("Marketing")
        with p.expect_response(lambda r: r.request.method == "POST" and r.url.endswith("/orgs")) as created:
            button(p, "Create").click()
        org = "/orgs/" + str(created.value.json()["id"])
        p.wait_for_url("**/app" + org + "**")
        self.visit(org + "/settings")
        field = p.get_by_placeholder("My Organization")
        expect(field).to_have_value("Marketing")
        field.fill("Sales")
        with p.expect_response(lambda r: r.request.method == "PUT" and r.url.endswith(org)):
            button(p, "Save Changes").click()
        p.reload()
        expect(field).to_have_value("Sales")
        button(p, "Delete Organization").click()
        button(p.get_by_role("alertdialog"), "Delete Organization").click()
        p.wait_for_url("**/app/orgs")
        expect(text(p, "Owner Team")).to_be_visible()
        expect(text(p, "Sales")).to_have_count(0)

    def test_member_lifecycle(self):
        p = self.page
        email, guest = self.register("Guest")
        invite = self.api("POST", self.org + "/invites", {"email": email})
        self.api("POST", "/invites/" + invite["token"] + "/accept", actor=guest)
        self.visit(self.project)
        p.get_by_role("tab", name="Members").click()
        button(p, "Add member").click()
        dialog = p.get_by_role("dialog")
        choose(p, dialog.get_by_role("combobox").first, f"Guest ({email})")
        button(dialog, "Add member").click()
        expect(button(p, "Remove Guest")).to_be_visible()
        item = self.issue(assigneeId=guest["userId"])
        button(p, "Remove Guest").click()
        with p.expect_response(lambda r: r.request.method == "DELETE" and "/members/" in r.url):
            button(p.get_by_role("alertdialog"), "Remove").click()
        expect(p.get_by_role("alertdialog")).to_have_count(0)
        expect(button(p, "Remove Guest")).to_have_count(0)
        self.assertIsNone(self.api("GET", self.issues + "/" + str(item["id"]))["assigneeId"])
        p.get_by_role("tab", name="Settings").click()
        button(p, "Delete Project").click()
        button(p.get_by_role("alertdialog"), "Delete").click()
        p.wait_for_url("**/projects")
        expect(text(p, "Launch")).to_have_count(0)

    def test_subtasks_comments(self):
        p = self.page
        self.issue()
        self.visit(self.project + "/board")
        text(p, "First card").click()
        p.get_by_placeholder("Add a subtask…").fill("Review")
        p.keyboard.press("Enter")
        button(p, "Complete subtask").click()
        button(p, "Reopen subtask").click()
        expect(button(p, "Complete subtask")).to_be_visible()
        button(p, "Delete subtask").click()
        expect(text(p, "Review")).to_have_count(0)
        p.get_by_placeholder("Add a comment...").fill("Looks good")
        button(p, "Comment").click()
        expect(text(p, "Looks good")).to_be_visible()
        button(p, "Delete comment").click()
        button(p.get_by_role("alertdialog"), "Delete").click()
        expect(text(p, "Looks good")).to_have_count(0)

    def test_columns_filters(self):
        p = self.page
        self.issue()
        self.issue("Second card", priority="HIGH")
        self.visit(self.project + "/board")
        button(p, "Column").click()
        p.locator("#column-name").fill("Review")
        button(p, "Create Column").click()
        button(p, "Options for Review").click()
        text(p, "Delete Column").click()
        button(p.get_by_role("alertdialog"), "Delete").click()
        expect(button(p, "Options for Review")).to_have_count(0)
        expect(text(p, "First card")).to_be_visible()
        button(p, "High").click()
        expect(text(p, "First card")).to_have_count(0)
        expect(text(p, "Second card")).to_be_visible()
        p.get_by_placeholder("Filter…").fill("First")
        expect(text(p, "Second card")).to_have_count(0)
        button(p, "Clear filters").click()
        expect(text(p, "First card")).to_be_visible()
        expect(text(p, "Second card")).to_be_visible()

    def test_shell(self):
        p = self.page
        self.visit(self.project)
        button(p, "Switch to dark theme").click()
        expect(button(p, "Switch to light theme")).to_be_visible()
        p.reload()
        expect(button(p, "Switch to light theme")).to_be_visible()
        p.keyboard.press("Control+k")
        p.get_by_placeholder("Search projects, organizations, actions…").fill("Launch")
        p.keyboard.press("Enter")
        p.wait_for_url("**/board")

    def test_sprint_and_issue_properties(self):
        p = self.page
        issue = self.issue()
        self.visit(self.project)
        button(p, "Sprint").click()
        p.get_by_placeholder("Sprint 1").fill("First sprint")
        p.get_by_placeholder("What should this sprint achieve?").fill("Ship release")
        button(p, "Create sprint").click()
        p.get_by_title("Activate sprint").click()
        expect(p.get_by_title("Complete sprint")).to_be_visible()
        p.get_by_placeholder("New label name…").fill("Shipping")
        button(p, "Add").click()
        expect(p.get_by_title("Delete label")).to_be_visible()
        self.visit(self.project + "/board")
        text(p, "First card").click()
        panel = p.get_by_role("dialog")
        for field, value in [("Issue title", "Updated"), ("Add a description…", "Ready")]:
            control = panel.get_by_placeholder(field)
            control.fill(value)
            with p.expect_response(lambda r: r.request.method == "PUT"):
                control.blur()
        for i, option in enumerate(["DONE", "High", "Owner", "5 points", "First sprint"]):
            with p.expect_response(lambda r: r.request.method in ("PUT", "PATCH")):
                choose(p, panel.get_by_role("combobox").nth(i), option)
        with p.expect_response(lambda r: r.request.method == "PUT"):
            panel.locator("input[type=date]").fill("2030-05-01")
        text(panel, "Add labels…").click()
        with p.expect_response(lambda r: r.request.method == "PUT"):
            button(p, "Shipping").click()
        updated = self.api("GET", self.issues + "/" + str(issue["id"]))
        for key, value in dict(title="Updated", description="Ready", priority="HIGH", status="DONE",
                               assigneeId=self.owner["userId"], dueDate="2030-05-01", storyPoints=5).items():
            self.assertEqual(updated[key], value, key)
        self.assertEqual(updated["labels"][0]["name"], "Shipping")
        self.assertEqual(self.api("GET", self.project + "/sprints/active")["pointsDone"], 5)
        self.visit(self.project)
        with p.expect_response(lambda r: r.request.method == "PUT" and "/sprints/" in r.url):
            p.get_by_title("Complete sprint").click()
        expect(p.get_by_title("Complete sprint")).to_have_count(0)
        with p.expect_response(lambda r: r.request.method == "DELETE" and "/labels/" in r.url):
            p.get_by_title("Delete label").click()
        expect(p.get_by_title("Delete label")).to_have_count(0)
        self.assertIsNone(self.api("GET", self.project + "/sprints/active"))

    def test_profile_accept(self):
        email, guest = self.register("Guest")
        self.api("POST", self.org + "/invites", {"email": email})
        self.visit("/profile", guest)
        expect(text(self.page, email)).to_be_visible()
        button(self.page, "View").click()
        button(self.page, "Accept Invite").click()
        self.page.wait_for_url("**/app/orgs")
        expect(text(self.page, "Owner Team")).to_be_visible()

    def test_duplicate_label(self):
        p = self.page
        self.api("POST", self.project + "/labels", dict(name="Bug", color="#aaa"))
        self.visit(self.project)
        field = p.get_by_placeholder("New label name…")
        field.fill("Bug")
        with p.expect_response(lambda r: r.request.method == "POST" and r.url.endswith("/labels")) as res:
            button(p, "Add").click()
        self.assertEqual(res.value.status, 409)
        self.errors.remove((409, self.project + "/labels"))
        expect(p.get_by_text("Label already exists").first).to_be_visible()
        expect(field).to_have_value("Bug")
        field.fill("Other")
        button(p, "Add").click()
        expect(text(p, "Other")).to_be_visible()

    def test_issue_list_creation(self):
        p = self.page
        self.visit(self.issues)
        button(p, "Create Issue").click()
        panel = p.get_by_role("dialog")
        panel.get_by_placeholder("Issue title").fill("List entry")
        choose(p, panel.get_by_role("combobox").nth(2), "DONE")
        button(panel, "Create Issue").click()
        expect(text(p, "List entry")).to_be_visible()
        self.assertEqual(self.api("GET", self.issues)[0]["status"], "DONE")
        expect(panel).to_have_count(0)
        choose(p, p.get_by_role("combobox").last, "To Do")
        expect(text(p, "List entry")).to_have_count(0)
        choose(p, p.get_by_role("combobox").last, "Done")
        expect(text(p, "List entry")).to_be_visible()

    def test_invite_registration(self):
        p = self.page
        email = secrets.token_hex(8) + "@example.test"
        invitation = self.api("POST", self.org + "/invites", dict(email=email))
        p.goto(BASE + "/invite/" + invitation["token"])
        p.locator("a[href^='/register']").click()
        p.locator("#name").fill("New member")
        p.locator("#email").fill(email)
        p.locator("#company").fill("New team")
        p.locator("#password").fill(self.password)
        button(p, "Create account").click()
        button(p, "Accept Invite").click()
        p.wait_for_url("**/app/orgs")
        expect(text(p, "Owner Team")).to_be_visible()

    def test_session_sign_in(self):
        p = self.page
        p.goto(BASE + "/login")
        p.locator("#remember").click()
        self.login(self.email)
        p.wait_for_url("**/app/orgs")
        self.assertTrue(p.evaluate("!!sessionStorage.accessToken && !localStorage.accessToken"))
        cookie = next(c for c in p.context.cookies() if c["name"] == "refresh_token")
        self.assertEqual(cookie["expires"], -1)
        p.reload()
        expect(text(p, "Owner Team")).to_be_visible()

    def test_column_guard(self):
        p = self.page
        self.issue()
        self.visit(self.project + "/board")
        expect(text(p, "First card")).to_be_visible()
        p.get_by_placeholder("Filter…").fill("No such card")
        button(p, "Options for " + self.columns[0]["name"]).click()
        text(p, "Delete Column").click()
        expect(button(p.get_by_role("alertdialog"), "Delete")).to_be_disabled()
        button(p, "Cancel").click()
        button(p, "Clear filters").click()
        expect(text(p, "First card")).to_be_visible()

    def test_public_pages(self):
        p = self.page
        p.goto(BASE + "/")
        expect(p.locator("#features")).to_be_visible()
        paths = set(p.locator("a[href^='/']").evaluate_all("links => links.map(l => l.pathname)"))
        self.assertTrue({"/docs", "/register", "/login"}.issubset(paths), paths)
        p.get_by_role("link", name="API reference").click()
        expect(p.get_by_text("Workly API").first).to_be_visible()
        for path in paths:
            self.assertTrue(p.request.get(BASE + path).ok, path)
        p.goto(BASE + "/docs")
        expect(p.get_by_role("heading", name="Start the stack")).to_be_visible()

    def test_comment_notification(self):
        p = self.page
        email, guest = self.register("Collaborator")
        invitation = self.api("POST", self.org + "/invites", {"email": email})
        self.api("POST", "/invites/" + invitation["token"] + "/accept", actor=guest)
        self.api("POST", self.project + "/members", {"userId": guest["userId"]})
        issue = self.issue()
        path = self.issues + "/" + str(issue["id"])
        self.api("POST", path + "/comments", {"body": "Feedback"}, actor=guest)
        self.visit(self.org)
        expect(text(p, "Launch")).to_be_visible()
        self.visit(self.org + "/members")
        expect(text(p, email)).to_be_visible()
        button(p, "Notifications").click()
        p.get_by_role("dialog").get_by_text("Collaborator commented").click()
        p.wait_for_url("**/app" + path)
        expect(text(p, "Feedback")).to_be_visible()
        expect(button(p, "Delete comment")).to_have_count(0)


if __name__ == "__main__":
    unittest.main(verbosity=2)
