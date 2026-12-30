"""End-to-end tests. Set WORKLY_TEST_URL to an isolated, disposable deployment."""
import os
import re
import secrets
import unittest
from datetime import date, timedelta, datetime, timezone
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

BASE = os.environ["WORKLY_TEST_URL"].rstrip("/")
expect.set_options(timeout=10000)


def button(parent, name):
    return parent.get_by_role("button", name=name, exact=True).first


def text(parent, value):
    return parent.get_by_text(value, exact=True).first


def choose(page, trigger, value):
    """Opens a menu and picks one item. Choices are checkbox items and actions are plain items."""
    trigger.click()
    menu = page.get_by_role("menu")
    menu.get_by_role("menuitemcheckbox", name=value, exact=True).or_(
        menu.get_by_role("menuitem", name=value, exact=True)).click()


def prop(parent, name):
    return parent.locator(f'[aria-describedby="prop-{name}"]')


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
        self.page.add_init_script("localStorage.accessToken ||= '" + token + "'")
        self.page.goto(BASE + "/app" + path)
        if re.search(r"/issues/[0-9]+$", path):
            # Loaded issue pages replace the loading heading with a breadcrumb.
            self.page.get_by_role("button", name="Copy link", exact=True).first.wait_for()
        else:
            self.page.locator("header h1").first.wait_for()

    def saved(self, method="PUT", part=""):
        """Waits for a successful write, because the screen changes before the server answers."""
        return self.page.expect_response(
            lambda r: r.request.method == method and part in r.url and r.ok)

    def panel(self):
        return self.page.get_by_role("complementary", name=re.compile("^Issue WRK-"))

    def join(self, name="Guest", project=False):
        email, guest = self.register(name)
        invite = self.api("POST", self.org + "/invites", {"email": email})
        self.api("POST", "/invites/" + invite["token"] + "/accept", actor=guest)
        if project:
            self.api("POST", self.project + "/members", {"userId": guest["userId"]})
        return email, guest

    def expect_workspace(self, name):
        expect(self.page.locator(".sidebar-account").first).to_contain_text(name)

    def issue(self, title="First card", **kwargs):
        return self.api("POST", self.issues, dict(title=title, **{"columnId": self.todo, **kwargs}))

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
        button(p, "Accept invitation").click()
        p.wait_for_url("**/app" + self.org)
        self.expect_workspace("Owner Team")

    def test_invite_link_and_revoke(self):
        p = self.page
        self.visit(self.org + "/invites")
        button(p, "Invite").click()
        dialog = p.get_by_role("dialog")
        dialog.get_by_label("Email").fill("future@example.test")
        button(dialog, "Create invite").click()
        expect(p.get_by_label("Invite link", exact=True)).to_have_value(re.compile(r".+/invite/[a-f0-9]+"))
        p.keyboard.press("Escape")
        row = p.get_by_role("row").filter(has_text="future@example.test")
        button(row, "Revoke").click()
        button(p.get_by_role("dialog"), "Revoke invite").click()
        expect(text(row, "Revoked")).to_be_visible()

    def test_notification_pagination(self):
        p = self.page
        email, guest = self.register("Guest")
        for n in range(21):
            org = self.api("POST", "/orgs", {"name": "Org " + str(n)})
            self.api("POST", f"/orgs/{org['id']}/invites", {"email": email})
        self.visit("/inbox", guest)
        expect(text(p, "Page 1 of 2")).to_be_visible()
        button(p, "Next").click()
        p.get_by_role("button", name=re.compile("invited to Org 0 ")).click()
        expect(p.get_by_role("heading", name="Join Org 0")).to_be_visible()
        button(p, "Decline").click()
        p.wait_for_url("**/app/orgs/*")
        self.assertEqual(self.api("GET", "/notifications/unread-count", actor=guest), 20)
        p.get_by_role("link", name=re.compile("Inbox")).click()
        with self.saved("PATCH", "/notifications"):
            button(p, "Mark all as read").click()
        expect(p.get_by_text("Unread.")).to_have_count(0)
        self.assertEqual(self.api("GET", "/notifications/unread-count", actor=guest), 0)

    def test_member_permissions(self):
        p = self.page
        _, guest = self.join(project=True)
        self.visit(self.project + "/members", guest)
        expect(text(p, "Guest")).to_be_visible()
        expect(button(p, "Add member")).to_have_count(0)
        expect(button(p, "Remove Owner")).to_have_count(0)
        # Members manage labels, but they cannot rename or delete the project.
        p.get_by_role("link", name="Settings", exact=True).last.click()
        expect(p.get_by_label("New label")).to_be_visible()
        expect(p.get_by_label("Project name")).to_have_count(0)
        expect(button(p, "Delete project")).to_have_count(0)
        self.visit(self.org + "/projects", guest)
        expect(p.get_by_role("cell", name="Launch")).to_be_visible()
        expect(button(p, "New project")).to_have_count(0)
        self.visit(self.org + "/members", guest)
        expect(text(p, "Owner")).to_be_visible()
        expect(button(p, "Invite")).to_have_count(0)
        self.visit(self.org + "/settings", guest)
        expect(text(p, "Only administrators change these settings")).to_be_visible()
        expect(button(p, "Delete organization")).to_have_count(0)

    def test_issue_link(self):
        issue = self.issue()
        self.visit(self.issues + "/" + str(issue["id"]))
        self.page.get_by_placeholder("Add a subtask").fill("Test deep link")
        self.page.keyboard.press("Enter")
        expect(text(self.page, "Test deep link")).to_be_visible()

    def test_issue_unassign(self):
        p = self.page
        issue = self.issue(assigneeId=self.owner["userId"])
        self.visit(self.issues)
        button(p, "First card").click()
        assignee = prop(self.panel(), "Assignee")
        with self.saved():
            choose(p, assignee, "Unassigned")
        expect(assignee).to_contain_text("Unassigned")
        self.assertIsNone(self.api("GET", self.issues + "/" + str(issue["id"]))["assigneeId"])

    def test_combined_filters(self):
        p = self.page
        self.issue()
        self.issue("Urgent item", priority="HIGHEST")
        self.issue("Closed item", priority="HIGHEST", status="DONE", columnId=self.columns[-1]["id"])
        self.visit(f"{self.issues}?column={self.todo}&priority=HIGHEST")
        expect(button(p, "Urgent item")).to_be_visible()
        expect(button(p, "First card")).to_have_count(0)
        expect(button(p, "Closed item")).to_have_count(0)
        # The board, the list and the sprints share the filters.
        p.get_by_role("link", name="Board", exact=True).click()
        expect(p.locator("article")).to_have_count(2)
        expect(button(p, "First card")).to_have_count(0)
        button(p, "Clear filters").click()
        expect(p.locator("article")).to_have_count(3)
        p.go_back()
        p.wait_for_url("**/issues?**")
        expect(button(p, "Urgent item")).to_be_visible()
        expect(button(p, "First card")).to_have_count(0)

    def test_board_order(self):
        p = self.page
        self.issue()
        self.issue("Second card")
        self.visit(self.project + "/board")
        cards = p.locator("article")
        # Playwright drops on the center. Aim at the upper part to insert above the card.
        with self.saved("PATCH", "/move"):
            cards.nth(1).drag_to(cards.nth(0), target_position={"x": 60, "y": 5})
        expect(cards.first).to_contain_text("Second card")
        p.reload()
        expect(cards.first).to_contain_text("Second card")
        with self.saved("PATCH", "/move"):
            cards.first.drag_to(p.get_by_role("region", name="Done"))
        expect(p.get_by_role("region", name="Done").locator("article")).to_contain_text("Second card")
        expect(cards.first).to_contain_text("First card")
        self.assertEqual(self.api("GET", self.issues + "?status=DONE")[0]["title"], "Second card")
        with self.saved("PATCH", "/move"):
            button(p, "Undo").click()
        expect(p.get_by_role("region", name="To Do").locator("article")).to_have_count(2)
        expect(cards.first).to_contain_text("Second card")
        self.assertEqual(self.api("GET", self.issues + "?status=DONE"), [])

    def test_mobile(self):
        p = self.page
        p.set_viewport_size({"width": 390, "height": 844})
        self.issue()
        self.visit(self.project + "/board")
        button(p, "First card").wait_for()
        self.assertGreater(p.locator("main").bounding_box()["width"], 350)
        button(p, "First card").click()
        self.assertGreater(self.panel().get_by_label("Title").bounding_box()["width"], 230)
        p.keyboard.press("Escape")
        expect(self.panel()).to_have_count(0)
        for path in ("", "/overview", "/members", "/projects"):
            self.visit(self.org + path)
            self.assertLessEqual(p.evaluate("document.documentElement.scrollWidth"), 390, path)
        button(p, "Open navigation").click()
        p.get_by_role("link", name=re.compile("Inbox")).click()
        p.wait_for_url("**/app/inbox")
        expect(p.get_by_role("link", name=re.compile("Inbox"))).not_to_be_in_viewport()

    def test_login_links(self):
        p = self.page
        p.goto(BASE + "/login")
        for path in p.locator("a[href^='/']").evaluate_all("links => links.map(l => l.pathname)"):
            self.assertTrue(p.request.get(BASE + path).ok, path)
        self.login(self.email)
        p.wait_for_url("**/app" + self.org)
        choose(p, button(p, "Your account"), "Log out")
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
        p.wait_for_url(f"**/app/orgs/{org}")
        self.expect_workspace("Team Workly")
        button(p, "Create a project").click()
        p.get_by_label("Project name").fill("Product launch")
        with p.expect_response(lambda r: r.request.method == "POST" and r.url.endswith("/projects")) as project:
            button(p, "Create project").click()
        pid = project.value.json()["id"]
        p.wait_for_url(f"**/projects/{pid}/board")
        button(p, "Add issue").click()
        with self.saved("POST", "/issues"):
            p.get_by_label("Issue title").fill("Verify launch")
            p.keyboard.press("Enter")
        expect(text(p, "Verify launch")).to_be_visible()
        p.reload()
        expect(text(p, "Verify launch")).to_be_visible()
        p.goto(BASE + "/swagger-ui/")
        expect(p.get_by_text("Workly API").first).to_be_visible()

    def test_organization(self):
        p = self.page
        self.visit("/orgs")
        button(p, "New organization").click()
        p.get_by_label("Organization name").fill("Marketing")
        with p.expect_response(lambda r: r.request.method == "POST" and r.url.endswith("/orgs")) as created:
            button(p, "Create organization").click()
        org = "/orgs/" + str(created.value.json()["id"])
        p.wait_for_url("**/app" + org)
        self.expect_workspace("Marketing")
        self.visit(org + "/settings")
        field = p.get_by_label("Organization name")
        expect(field).to_have_value("Marketing")
        field.fill("Sales")
        with self.saved("PUT", org):
            button(p, "Save changes").click()
        p.reload()
        expect(field).to_have_value("Sales")
        button(p, "Delete organization").click()
        button(p.get_by_role("dialog"), "Delete organization").click()
        p.wait_for_url("**/app/orgs")
        expect(p.locator("main").get_by_text("Owner Team", exact=True)).to_be_visible()
        expect(text(p, "Sales")).to_have_count(0)

    def test_member_lifecycle(self):
        p = self.page
        email, guest = self.join()
        self.visit(self.project + "/members")
        button(p, "Add member").click()
        dialog = p.get_by_role("dialog")
        dialog.get_by_role("combobox").first.select_option(f"Guest ({email})")
        button(dialog, "Add member").click()
        expect(button(p, "Remove Guest")).to_be_visible()
        expect(button(p, "Remove Owner")).to_be_disabled()
        item = self.issue(assigneeId=guest["userId"])
        button(p, "Remove Guest").click()
        with self.saved("DELETE", "/members/"):
            button(p.get_by_role("dialog"), "Remove member").click()
        expect(p.get_by_role("dialog")).to_have_count(0)
        expect(button(p, "Remove Guest")).to_have_count(0)
        self.assertIsNone(self.api("GET", self.issues + "/" + str(item["id"]))["assigneeId"])
        p.goto(BASE + "/app" + self.project + "/settings")
        button(p, "Delete project").click()
        button(p.get_by_role("dialog"), "Delete project").click()
        p.wait_for_url("**/projects")
        expect(text(p, "Launch")).to_have_count(0)

    def test_subtasks_comments(self):
        p = self.page
        self.issue()
        self.visit(self.project + "/board")
        button(p, "First card").click()
        p.get_by_placeholder("Add a subtask").fill("Review")
        p.keyboard.press("Enter")
        subtask = p.get_by_role("checkbox", name="Review")
        for done in (True, False):
            with self.saved(part="/subtasks/"):
                subtask.click()
            expect(subtask).to_be_checked(checked=done)
        text(p, "Review").hover()
        button(p, "Delete subtask Review").click()
        expect(subtask).to_have_count(0)
        p.get_by_placeholder("Write a comment").fill("Looks good")
        button(p, "Comment").click()
        expect(p.locator("p").get_by_text("Looks good", exact=True)).to_be_visible()
        text(p, "Looks good").hover()
        button(p, "Delete comment").click()
        button(p.get_by_role("dialog"), "Delete comment").click()
        expect(text(p, "Looks good")).to_have_count(0)

    def test_columns_filters(self):
        p = self.page
        self.issue()
        self.issue("Second card", priority="HIGH")
        self.visit(self.project + "/board")
        button(p, "Add column").click()
        p.get_by_label("Column name").fill("Review")
        p.keyboard.press("Enter")
        choose(p, button(p, "Options for Review"), "Rename column")
        p.get_by_label("Column name").fill("Checks")
        with self.saved("PUT", "/columns/"):
            p.keyboard.press("Enter")
        # A move changes two columns, one after the other. "Done" is the second one.
        with self.saved("PUT", "/columns/" + str(self.columns[-1]["id"])):
            choose(p, button(p, "Options for Checks"), "Move left")
        self.assertEqual([c["name"] for c in self.api("GET", self.project + "/columns")][-2:], ["Checks", "DONE"])
        choose(p, button(p, "Options for Checks"), "Delete column")
        button(p.get_by_role("dialog"), "Delete column").click()
        expect(button(p, "Options for Checks")).to_have_count(0)
        expect(button(p, "First card")).to_be_visible()
        choose(p, button(p, "Priority"), "High")
        p.keyboard.press("Escape")
        expect(button(p, "First card")).to_have_count(0)
        expect(button(p, "Second card")).to_be_visible()
        p.get_by_label("Filter issues").fill("First")
        expect(button(p, "Second card")).to_have_count(0)
        button(p, "Clear filters").click()
        expect(button(p, "First card")).to_be_visible()
        expect(button(p, "Second card")).to_be_visible()

    def test_shell(self):
        p = self.page
        self.visit(self.project)
        dark = p.locator("html.dark")
        choose(p, button(p, "Your account"), "Dark theme")
        expect(dark).to_have_count(1)
        p.reload()
        expect(dark).to_have_count(1)
        choose(p, button(p, "Your account"), "Light theme")
        expect(dark).to_have_count(0)
        p.keyboard.press("Control+k")
        p.get_by_placeholder("Search issues, projects and pages").fill("Launch")
        expect(p.get_by_role("option", name="Launch").first).to_be_visible()
        p.keyboard.press("Enter")
        p.wait_for_url("**/board")
        p.locator("header h1").wait_for()
        p.keyboard.press("c")
        expect(p.get_by_role("dialog", name="New issue")).to_be_visible()
        p.keyboard.press("Escape")
        expect(p.get_by_role("dialog")).to_have_count(0)

    def test_sprint_and_issue_properties(self):
        p = self.page
        issue = self.issue()
        self.api("POST", self.project + "/labels", dict(name="Shipping", color="#28794a"))
        self.visit(self.project + "/sprints")
        button(p, "New sprint").click()
        dialog = p.get_by_role("dialog")
        dialog.get_by_label("Name").fill("First sprint")
        dialog.get_by_label("Goal").fill("Ship release")
        button(dialog, "Create sprint").click()
        button(p, "Start sprint").click()
        expect(button(p, "Complete sprint")).to_be_visible()
        self.visit(self.project + "/board")
        button(p, "First card").click()
        panel = self.panel()
        for field, value in [("Title", "Updated"), ("Description", "Ready")]:
            control = panel.get_by_label(field, exact=True)
            control.fill(value)
            with self.saved():
                control.blur()
        for field, option in [("Status", "Done"), ("Priority", "High"), ("Assignee", "Owner"),
                              ("Estimate", "5 points"), ("Sprint", "First sprint")]:
            with self.saved("PATCH" if field == "Status" else "PUT"):
                choose(p, prop(panel, field), option)
        prop(panel, "Due date").click()
        with self.saved():
            p.get_by_role("menu").locator("input[type=date]").fill("2030-05-01")
        p.keyboard.press("Escape")
        with self.saved():
            choose(p, prop(panel, "Labels"), "Shipping")
        p.keyboard.press("Escape")
        updated = self.api("GET", self.issues + "/" + str(issue["id"]))
        for key, value in dict(title="Updated", description="Ready", priority="HIGH", status="DONE",
                               assigneeId=self.owner["userId"], dueDate="2030-05-01", storyPoints=5).items():
            self.assertEqual(updated[key], value, key)
        self.assertEqual(updated["labels"][0]["name"], "Shipping")
        self.assertEqual(self.api("GET", self.project + "/sprints/active")["pointsDone"], 5)
        self.visit(self.project + "/sprints")
        button(p, "Complete sprint").click()
        with self.saved("PUT", "/sprints/"):
            button(p.get_by_role("dialog"), "Complete sprint").click()
        expect(button(p, "Complete sprint")).to_have_count(0)
        self.assertIsNone(self.api("GET", self.project + "/sprints/active"))
        self.visit(self.project + "/settings")
        button(p, "Delete label Shipping").click()
        with self.saved("DELETE", "/labels/"):
            button(p.get_by_role("dialog"), "Delete label").click()
        expect(button(p, "Delete label Shipping")).to_have_count(0)

    def test_profile_accept(self):
        p = self.page
        email, guest = self.register("Guest")
        self.api("POST", self.org + "/invites", {"email": email})
        self.visit("/profile", guest)
        expect(p.get_by_label("Email")).to_have_value(email)
        p.get_by_label("Name", exact=True).fill("Renamed Guest")
        with self.saved("PUT", "/user"):
            button(p, "Save changes").click()
        expect(button(p, "Your account")).to_contain_text("Renamed Guest")
        p.get_by_role("link", name=re.compile("Inbox")).click()
        p.get_by_role("link", name="Invitations (1)").click()
        button(p, "Accept").click()
        p.wait_for_url("**/app" + self.org)
        self.expect_workspace("Owner Team")

    def test_duplicate_label(self):
        p = self.page
        self.api("POST", self.project + "/labels", dict(name="Bug", color="#aaa"))
        self.visit(self.project + "/settings")
        field = p.get_by_label("New label")
        field.fill("Bug")
        with p.expect_response(lambda r: r.request.method == "POST" and r.url.endswith("/labels")) as res:
            button(p, "Add label").click()
        self.assertEqual(res.value.status, 409)
        self.errors.remove((409, self.project + "/labels"))
        expect(p.get_by_text("Label already exists").first).to_be_visible()
        expect(field).to_have_value("Bug")
        field.fill("Other")
        button(p, "Add label").click()
        expect(p.get_by_label("Name of Other")).to_be_visible()

    def test_issue_list_creation(self):
        p = self.page
        self.visit(self.issues)
        button(p, "New issue").click()
        dialog = p.get_by_role("dialog")
        dialog.get_by_label("Issue title").fill("List entry")
        choose(p, button(dialog, "Status"), "Done")
        button(dialog, "Create issue").click()
        expect(button(p, "List entry")).to_be_visible()
        self.assertEqual(self.api("GET", self.issues)[0]["status"], "DONE")
        expect(dialog).to_have_count(0)
        status = p.locator(".toolbar").get_by_role("button", name=re.compile("^Status"))
        choose(p, status, "To Do")
        p.keyboard.press("Escape")
        expect(button(p, "List entry")).to_have_count(0)
        choose(p, status, "Done")
        p.keyboard.press("Escape")
        expect(button(p, "List entry")).to_be_visible()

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
        button(p, "Accept invitation").click()
        p.wait_for_url("**/app" + self.org)
        self.expect_workspace("Owner Team")

    def test_session_sign_in(self):
        p = self.page
        p.goto(BASE + "/login")
        p.locator("#remember").click()
        self.login(self.email)
        p.wait_for_url("**/app" + self.org)
        self.assertTrue(p.evaluate("!!sessionStorage.accessToken && !localStorage.accessToken"))
        cookie = next(c for c in p.context.cookies() if c["name"] == "refresh_token")
        self.assertEqual(cookie["expires"], -1)
        p.reload()
        self.expect_workspace("Owner Team")

    def test_column_guard(self):
        p = self.page
        self.issue()
        self.visit(self.project + "/board")
        expect(button(p, "First card")).to_be_visible()
        p.get_by_label("Filter issues").fill("No such card")
        expect(button(p, "First card")).to_have_count(0)
        choose(p, button(p, "Options for To Do"), "Delete column")
        dialog = p.get_by_role("dialog", name="Move the issues first")
        expect(dialog).to_contain_text("1 issue")
        expect(button(dialog, "Delete column")).to_have_count(0)
        p.keyboard.press("Escape")
        button(p, "Clear filters").click()
        expect(button(p, "First card")).to_be_visible()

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
        email, guest = self.join("Collaborator", project=True)
        issue = self.issue()
        path = self.issues + "/" + str(issue["id"])
        self.api("POST", path + "/comments", {"body": "Feedback"}, actor=guest)
        self.visit(self.org + "/members")
        expect(text(p, email)).to_be_visible()
        p.get_by_role("link", name=re.compile("Inbox")).click()
        p.get_by_role("button", name=re.compile("Collaborator commented")).click()
        p.wait_for_url("**/app" + path)
        expect(text(p, "Feedback")).to_be_visible()
        expect(button(p, "Delete comment")).to_have_count(0)

    def test_my_work(self):
        p = self.page
        today = date.today()
        mine = self.owner["userId"]
        self.issue("Late card", assigneeId=mine, dueDate=str(today - timedelta(3)))
        self.issue("Later card", assigneeId=mine, dueDate=str(today + timedelta(5)))
        self.issue("Not mine")
        self.issue("Finished card", assigneeId=mine, status="DONE", columnId=self.columns[-1]["id"])
        self.visit(self.org)
        expect(button(p, "Late card")).to_be_visible()
        expect(button(p, "Later card")).to_be_visible()
        expect(button(p, "Not mine")).to_have_count(0)
        expect(button(p, "Finished card")).to_have_count(0)
        p.locator(".fortnight button").nth(5).click()
        expect(button(p, "Late card")).to_have_count(0)
        button(p, "Show all").click()
        button(p, "Reported by me").click()
        expect(button(p, "Not mine")).to_be_visible()

    def test_menu_does_not_open_issue(self):
        p = self.page
        self.issue()
        for view in ("board", "issues"):
            self.visit(self.project + "/" + view)
            row = p.locator("main [data-issue]").first
            row.get_by_role("button", name=re.compile("riority")).first.click()
            p.get_by_role("menuitemcheckbox", name="Urgent").click()
            expect(p.get_by_role("menu")).to_have_count(0)
            expect(self.panel()).to_have_count(0)
            row.click(position={"x": 100, "y": 4})
            expect(self.panel()).to_be_visible()

    def test_bulk_edit_and_undo(self):
        p = self.page
        self.issue(priority="LOW")
        self.issue("Second card", priority="HIGH")
        self.issue("Third card", priority="MEDIUM")
        self.visit(self.issues)
        rows = p.locator("tbody tr[data-issue]")
        rows.nth(0).get_by_role("checkbox").check()
        rows.nth(1).get_by_role("checkbox").check()
        bar = p.get_by_role("toolbar")
        expect(bar).to_contain_text("2 selected")
        choose(p, button(bar, "Priority"), "Urgent")
        expect(p.get_by_text("on 2 issues")).to_be_visible()

        def priorities():
            return {i["title"]: i["priority"] for i in self.api("GET", self.issues)}
        self.assertEqual(priorities(), {"First card": "HIGHEST", "Second card": "HIGHEST", "Third card": "MEDIUM"})
        writes = []
        p.on("response", lambda r: writes.append(r.status) if r.request.method == "PUT" else None)
        button(p, "Undo").click()
        expect(rows.nth(0)).to_contain_text("Low")
        expect(rows.nth(1)).to_contain_text("High")
        p.wait_for_load_state("networkidle")
        while len(writes) < 2:
            p.wait_for_event("response")
        self.assertEqual(priorities(), {"First card": "LOW", "Second card": "HIGH", "Third card": "MEDIUM"})
        p.keyboard.press("Escape")
        expect(bar).to_have_count(0)

    def test_failed_refresh(self):
        p = self.page
        self.issue(assigneeId=self.owner["userId"])
        other = self.org + "/projects/" + str(self.api("POST", self.org + "/projects", {"name": "Other"})["id"])
        self.visit(self.project + "/board")
        expect(button(p, "First card")).to_be_visible()
        # A failed refresh keeps the board, and a failed project does not block the others.
        p.route("**" + self.issues, lambda r: r.fulfill(status=500, json={"message": "Broken"})
                if r.request.method == "GET" else r.continue_())
        button(p, "Add issue").click()
        p.get_by_label("Issue title").fill("New card")
        with p.expect_response(lambda r: r.status == 500):
            p.keyboard.press("Enter")
        p.wait_for_timeout(2500)
        expect(button(p, "First card")).to_be_visible()
        self.visit(self.org)
        expect(p.get_by_role("alert").filter(has_text="Launch")).to_be_visible()
        p.goto(BASE + "/app" + other + "/board")
        expect(button(p, "Options for To Do")).to_be_visible()
        p.goto(BASE + "/app" + self.project + "/board")
        expect(text(p, "Workly could not load this project")).to_be_visible()
        self.assertEqual(set(self.errors), {(500, self.issues)})
        self.errors.clear()

    def test_unsaved_text(self):
        p = self.page
        issue = self.issue()
        self.issue("Second card")
        self.visit(self.project + "/board")
        button(p, "First card").click()
        comment = p.get_by_placeholder("Write a comment")
        comment.fill("Half a thought")
        button(p, "Next issue").click()
        expect(comment).to_have_value("")
        button(p, "Previous issue").click()
        expect(comment).to_have_value("Half a thought")
        self.panel().get_by_label("Description").fill("Typed text")
        with self.saved():
            p.go_back()
        self.assertEqual(self.api("GET", self.issues + "/" + str(issue["id"]))["description"], "Typed text")

    def test_panel_steps(self):
        p = self.page
        self.issue()
        self.issue("Second card")
        self.visit(self.project + "/board")
        button(p, "First card").click()
        title = self.panel().get_by_label("Title")
        expect(title).to_have_value("First card")
        button(p, "Next issue").click()
        expect(title).to_have_value("Second card")
        p.keyboard.press("k")
        expect(title).to_have_value("First card")
        p.reload()
        expect(title).to_have_value("First card")
        p.keyboard.press("Escape")
        expect(self.panel()).to_have_count(0)

    def test_sprint_drag(self):
        p = self.page
        issue = self.issue()
        sprint = self.api("POST", self.project + "/sprints", {"name": "Sprint 1"})
        self.visit(self.project + "/sprints")
        planned = p.get_by_role("region", name="Sprint 1")
        backlog = p.get_by_role("region", name="Backlog")

        def sprint_id():
            return self.api("GET", self.issues + "/" + str(issue["id"]))["sprintId"]
        with self.saved():
            backlog.locator("[data-issue]").drag_to(planned)
        expect(planned.locator("[data-issue]")).to_have_count(1)
        self.assertEqual(sprint_id(), sprint["id"])
        with self.saved():
            choose(p, button(planned, "Move to a sprint"), "No sprint")
        expect(backlog.locator("[data-issue]")).to_have_count(1)
        self.assertIsNone(sprint_id())

    def test_legacy_filter_link(self):
        p = self.page
        self.issue()
        self.issue("Closed item", status="DONE")
        self.issue("Other column", status="DONE", columnId=self.columns[-1]["id"])
        self.visit(f"{self.issues}?columnId={self.todo}&status=DONE")
        expect(button(p, "Closed item")).to_be_visible()
        expect(p.locator("tbody tr[data-issue]")).to_have_count(1)
        button(p, "Clear filters").click()
        expect(p.locator("tbody tr[data-issue]")).to_have_count(3)
        p.reload()
        expect(p.locator("tbody tr[data-issue]")).to_have_count(3)

    def test_profile_changes(self):
        p = self.page
        self.visit("/profile")
        p.get_by_label("Name", exact=True).fill("Renamed Owner")
        password = secrets.token_hex(12) + "Az9"
        p.locator("input[type=password]").fill(password)
        with self.saved("PUT", "/user"):
            button(p, "Save changes").click()
        expect(text(p, "Changes saved")).to_be_visible()
        login = self.api("POST", "/auth/login", dict(email=self.email, password=password), public=True)
        self.assertEqual(self.api("GET", "/user", actor=login)["name"], "Renamed Owner")
        p.reload()
        expect(p.get_by_label("Name", exact=True)).to_have_value("Renamed Owner")

    def test_project_label_changes(self):
        p = self.page
        self.api("POST", self.project + "/labels", dict(name="Bug", color="#123456"))
        self.visit(self.project + "/settings")
        p.get_by_label("Project name").fill("Release")
        with self.saved("PUT", "/projects/"):
            button(p, "Save name").click()
        expect(p.locator("header h1")).to_have_text("Release")
        with self.saved("PUT", "/labels/"):
            choose(p, button(p, "Change color of Bug"), "Red")
        field = p.get_by_label("Name of Bug")
        field.fill("Defect")
        with self.saved("PUT", "/labels/"):
            field.press("Enter")
        expect(p.get_by_label("Name of Defect")).to_be_visible()
        label = self.api("GET", self.project + "/labels")[0]
        self.assertEqual((label["name"], label["color"]), ("Defect", "#bf2f2f"))
        self.assertEqual(self.api("GET", self.project)["name"], "Release")

    def test_sprint_edit_delete(self):
        p = self.page
        sprint = self.api("POST", self.project + "/sprints", dict(name="Planning"))
        self.issue(sprintId=sprint["id"])
        self.visit(self.project + "/sprints")
        choose(p, button(p, "Options for Planning"), "Edit sprint")
        dialog = p.get_by_role("dialog")
        dialog.get_by_label("Name").fill("Delivery")
        dialog.get_by_label("Start").fill("2030-04-01")
        dialog.get_by_label("End").fill("2030-04-15")
        with self.saved("PUT", "/sprints/"):
            button(dialog, "Save sprint").click()
        updated = self.api("GET", self.project + "/sprints")[0]
        self.assertEqual((updated["startDate"], updated["endDate"]), ("2030-04-01", "2030-04-15"))
        choose(p, button(p, "Options for Delivery"), "Delete sprint")
        with self.saved("DELETE", "/sprints/"):
            button(dialog, "Delete sprint").click()
        expect(button(p.get_by_role("region", name="Backlog"), "First card")).to_be_visible()
        self.assertIsNone(self.api("GET", self.issues)[0]["sprintId"])

    def test_legacy_create_links(self):
        p = self.page
        for path, title in [("/projects", "New project"), ("/invites", "Invite to Owner Team")]:
            self.visit(self.org + path + "?create=true")
            dialog = p.get_by_role("dialog", name=title)
            expect(dialog).to_be_visible()
            p.keyboard.press("Escape")
            expect(dialog).to_have_count(0)
            p.wait_for_url("**/app" + self.org + path)

    def test_member_cannot_create_via_link(self):
        p = self.page
        _, guest = self.join()
        self.visit(self.org + "/projects?create=true", guest)
        expect(p.get_by_role("heading", name="All projects")).to_be_visible()
        expect(p.get_by_role("dialog")).to_have_count(0)

    def test_switch_workspace_from_search(self):
        p = self.page
        org = self.api("POST", "/orgs", {"name": "Research team"})
        self.visit(self.project + "/board")
        expect(button(p, "Options for To Do")).to_be_visible()
        p.keyboard.press("Control+k")
        p.get_by_role("combobox").fill("Research team")
        p.get_by_role("option", name="Research team").click()
        p.wait_for_url("**/app/orgs/" + str(org["id"]))
        self.expect_workspace("Research team")
        p.keyboard.press("Control+k")
        p.get_by_role("combobox").fill("Invites")
        p.get_by_role("option", name="Invites", exact=True).click()
        p.wait_for_url("**/invites")
        expect(button(p, "Invite")).to_be_visible()

    def test_create_another_and_sort(self):
        p = self.page
        self.visit(self.issues)
        button(p, "New issue").click()
        dialog = p.get_by_role("dialog")
        field = dialog.get_by_label("Issue title")
        field.fill("Zulu")
        choose(p, button(dialog, "Priority"), "High")
        choose(p, button(dialog, "Assignee"), "Owner")
        dialog.get_by_label("Create another").check()
        with self.saved("POST", "/issues"):
            button(dialog, "Create issue").click()
        expect(field).to_have_value("")
        field.fill("Alpha")
        dialog.get_by_label("Create another").uncheck()
        with self.saved("POST", "/issues"):
            button(dialog, "Create issue").click()
        expect(dialog).to_have_count(0)
        rows = p.locator("tbody tr[data-issue]")
        expect(rows).to_have_count(2)
        for item in self.api("GET", self.issues):
            self.assertEqual((item["priority"], item["assigneeId"]), ("HIGH", self.owner["userId"]))
        choose(p, button(p, "Group by: Status"), "Nothing")
        header = p.locator("thead").get_by_role("button", name=re.compile("^Title"))
        header.click()
        expect(rows.first).to_contain_text("Alpha")
        header.click()
        expect(rows.first).to_contain_text("Zulu")
        p.reload()
        expect(rows.first).to_contain_text("Zulu")
        expect(button(p, "Group by: Nothing")).to_be_visible()

    def test_quick_priority_changes(self):
        p = self.page
        self.issue()
        self.visit(self.project + "/board")
        button(p, "First card").click()
        priority = prop(self.panel(), "Priority")
        # Hold the first write at the browser while the user makes a second edit.
        p.evaluate("""() => {
            const send = window.fetch.bind(window);
            const gate = new Promise(resolve => window.releaseSave = resolve);
            window.fetch = async (url, init) => {
                if (init?.method === 'PUT' && JSON.parse(init.body).priority === 'HIGH') {
                    window.firstPending = true;
                    await gate;
                }
                return send(url, init);
            };
        }""")
        writes = []
        p.on("response", lambda r: writes.append(r.request.post_data_json["priority"])
             if r.request.method == "PUT" and "/issues/" in r.url else None)
        choose(p, priority, "High")
        p.wait_for_function("window.firstPending === true")
        choose(p, priority, "Low")
        expect(priority).to_contain_text("Low")
        p.evaluate("window.releaseSave()")
        while len(writes) < 2:
            p.wait_for_event("response")
        self.assertEqual(writes, ["HIGH", "LOW"])
        p.wait_for_load_state("networkidle")
        expect(priority).to_contain_text("Low")
        self.assertEqual(self.api("GET", self.issues)[0]["priority"], "LOW")


    def test_issue_tools(self):
        p = self.page
        parent = self.issue("Parent")
        card = self.issue()
        self.visit(self.issues + "/" + str(card["id"]))
        p.locator("summary").filter(has_text="Links, files").click()
        with self.saved():
            p.get_by_label("Issue type").select_option("Bug")
        with self.saved():
            p.get_by_label("Parent issue").select_option(str(parent["id"]))
        with self.saved("POST", "/files"):
            p.locator('input[type=file]').set_input_files(dict(name="notes.txt", mimeType="text/plain", buffer=b"Notes"))
        with p.expect_download() as download:
            button(p, "notes.txt").click()
        self.assertEqual(download.value.path().read_bytes(), b"Notes")
        p.get_by_label("Minutes").fill("75")
        button(p, "Log time").click()
        expect(text(p, "Time logged · 1h 15m")).to_be_visible()
        button(p, "Archive issue").click()
        button(p, "Archive").click()
        p.wait_for_url("**/board")
        self.visit(self.project + "/settings")
        with self.saved():
            button(p, "Restore").click()
        expect(text(p, "No archived issues")).to_be_visible()
        updated = self.api("GET", self.issues + "/" + str(card["id"]))
        self.assertEqual((updated["parentId"], updated["kind"]), (parent["id"], "Bug"))

    def test_csv_transfer(self):
        p = self.page
        self.visit(self.project + "/settings")
        p.locator('input[type=file]').set_input_files(dict(name="rows.csv", mimeType="text/csv",
                                                           buffer=b"title,priority\nTest transfer,HIGH\n"))
        expect(button(p, "Import 1 issue")).to_be_visible()
        self.assertEqual(self.api("GET", self.issues), [])
        with self.saved("POST", "/csv"):
            button(p, "Import 1 issue").click()
        with p.expect_download() as download:
            button(p, "Export CSV").click()
        self.assertIn("Test transfer", download.value.path().read_text())

    def test_access_changes(self):
        self.join()
        self.visit(self.org + "/members")
        p = self.page
        for action in ["Make admin", "Make member", "Remove member"]:
            choose(p, button(p, "Manage Guest"), action)
            with self.saved("DELETE" if action == "Remove member" else "PUT", "/members/"):
                button(p, action).click()
            p.wait_for_load_state("networkidle")
        expect(text(p, "Recent access changes")).to_be_visible()
        expect(button(p, "Manage Guest")).to_have_count(0)

    def test_mentions_edit(self):
        email, guest = self.join(project=True)
        card = self.issue()
        self.visit(self.issues + "/" + str(card["id"]))
        p = self.page
        p.get_by_label("Write a comment").fill("**Please check**")
        p.get_by_label("Mention a teammate").select_option(email)
        with self.saved("POST", "/comments"):
            button(p, "Comment").click()
        expect(p.locator(".comment strong").filter(has_text="Please check")).to_be_visible()
        self.assertIn("mentioned you", self.api("GET", "/notifications", actor=guest)["content"][0]["message"])
        button(p, "Edit comment").click()
        p.get_by_role("textbox", name="Edit comment").fill("Done reviewing")
        button(p, "Save comment").click()
        expect(text(p, "Done reviewing")).to_be_visible()



    def test_status_mapping_and_background_updates(self):
        p = self.page
        item = self.issue()
        self.visit(self.project + "/settings")
        with self.saved():
            p.get_by_label("Status for " + self.columns[0]["name"], exact=True).select_option("DONE")
        self.assertEqual(self.api("GET", self.issues + "/" + str(item["id"]))["status"], "DONE")
        self.visit(self.project + "/board")
        expect(text(p, "First card")).to_be_visible()
        self.issue("From another browser")
        expect(text(p, "From another browser")).to_be_visible(timeout=15000)



    def test_planning_workflow(self):
        p = self.page
        self.join(project=True)
        item = self.issue("Review plan", dueDate=datetime.now(timezone.utc).date().isoformat())
        self.visit(self.project + "/settings")
        def setting(kind, name):
            p.get_by_label("Add to project").select_option(kind)
            p.get_by_label("Setting name").fill(name)
            if kind == "milestone":
                p.get_by_label("Target date").fill(datetime.now(timezone.utc).date().isoformat())
            with self.saved("POST", "/planning"):
                button(p, "Add setting").click()
            expect(text(p, name)).to_be_visible()
        setting("field", "Client name")
        setting("milestone", "Launch window")
        setting("rule", "Notify reporter")
        self.visit(self.issues + "/" + str(item["id"]))
        p.locator("summary").filter(has_text="Links, files").click()
        with self.saved():
            p.get_by_label("Milestone or release").select_option(label="Launch window")
        p.get_by_label("Client name").fill("Orchid")
        with self.saved():
            p.get_by_label("Client name").press("Tab")
        p.get_by_text("Additional assignees", exact=False).first.click()
        with self.saved():
            p.get_by_role("checkbox", name="Guest").click()
        expect(p.get_by_role("checkbox", name="Guest")).to_be_checked()
        p.get_by_label("Repeat issue").select_option("week")
        p.get_by_label("Next occurrence").fill((datetime.now(timezone.utc).date() + timedelta(days=7)).isoformat())
        with self.saved():
            button(p, "Save repeat schedule").click()
        text(p, "Save as issue template").click()
        p.get_by_label("Template name").fill("Customer review")
        with self.saved("POST", "/planning"):
            button(p, "Save template").click()
        self.visit(self.project + "/plan")
        expect(button(p, "Review plan")).to_be_visible()
        button(p, "Timeline").click()
        expect(text(p, "Launch window")).to_be_visible()
        self.visit(self.project + "/reports")
        expect(text(p, "Launch window")).to_be_visible()
        text(p, "Customize dashboard").click()
        p.get_by_label("Dashboard name").fill("Weekly review")
        button(p, "Save dashboard").click()
        expect(button(p, "Weekly review")).to_be_visible()
        button(p, "New issue").click()
        p.get_by_label("Issue template").select_option(label="Customer review")
        expect(p.get_by_label("Issue title", exact=True)).to_have_value("Review plan")

    def test_private_views(self):
        p = self.page
        self.issue("Review budget")
        self.issue("Plan release")
        self.visit(self.project + "/board")
        p.get_by_label("Filter issues").fill("budget")
        expect(text(p, "Plan release")).to_have_count(0)
        button(p, "Saved views").click()
        p.get_by_placeholder("View name").fill("Finance only")
        button(p, "Save view").click()
        button(p, "Clear filters").click()
        expect(text(p, "Plan release")).to_be_visible()
        button(p, "Saved views").click()
        button(p, "Finance only").click()
        expect(text(p, "Plan release")).to_have_count(0)
        expect(text(p, "Review budget")).to_be_visible()



if __name__ == "__main__":
    unittest.main(verbosity=2)
