"""Exercise the full HTTP contract on a disposable Workly deployment."""
from concurrent.futures import ThreadPoolExecutor
import json
import re
import secrets
import sys
from http.cookiejar import CookieJar
from urllib.error import HTTPError
from urllib.request import Request, build_opener, HTTPCookieProcessor

base = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:3000"
visited = set()


class Client:
    def __init__(self):
        self.cookies = CookieJar()
        self.http = build_opener(HTTPCookieProcessor(self.cookies))
        self.access = None
        self.email = secrets.token_hex(8) + "@example.test"
        self.password = secrets.token_hex(12)

    def call(self, method, path, data=None, expect=200, cookie=None):
        headers = {"Content-Type": "application/json"}
        if self.access:
            headers["Authorization"] = "Bearer " + self.access
        if cookie:
            headers["Cookie"] = "refresh_token=" + cookie
        body = json.dumps(data).encode() if data is not None else None
        req = Request(base + path, body, headers, method=method)
        try:
            res = self.http.open(req, timeout=15)
        except HTTPError as err:
            res = err
        raw = res.read()
        assert res.status == expect, (method, path, res.status, raw[:300])
        if expect < 300:
            visited.add((method.lower(), path.split("?")[0]))
        return json.loads(raw) if raw else None

    def register(self):
        data = dict(name="Test user", email=self.email, password=self.password, orgName="Sample")
        result = self.call("POST", "/auth/register", data)
        self.access = result["accessToken"]
        self.uid = result["userId"]
        self.org = "/orgs/" + str(result["organizationId"])
        self.call("POST", "/auth/register", data, 409)


owner, guest = Client(), Client()
api, other = owner.call, guest.call
api("GET", "/user", expect=401)
assert api("GET","/server/brand")["brand"]
assert api("GET", "/auth/options") == {"registration": "open", "email": False}
api("POST", "/auth/code", dict(purpose="reset", email=owner.email), 400)
api("POST", "/auth/reset", dict(email=owner.email), 400)
owner.register()
guest.register()
old = next(iter(owner.cookies)).value
owner.access = api("POST", "/auth/refresh")["accessToken"]
api("POST", "/auth/refresh", cookie=old, expect=401)
api("POST", "/auth/logout", expect=204)
api("POST", "/auth/refresh", expect=401)
owner.access = api("POST", "/auth/login", dict(email=owner.email, password=owner.password))["accessToken"]
assert api("GET", "/user")["id"] == owner.uid
assert api("PUT", "/user", dict(name="New name"))["name"] == "New name"
extra = api("POST", "/user", dict(name="Example", email=secrets.token_hex(8)+"@example.test",
                                   password=owner.password, orgName="Example"))
assert extra["organizationSlug"]
assert len(api("GET", "/orgs")) == 1
demo = "/orgs/" + str(api("POST", "/orgs", dict(name="Sandbox", demo=True))["id"])
assert len(api("GET", demo + "/projects")) == 2
api("DELETE", demo)
org = "/orgs/" + str(api("POST", "/orgs", dict(name="Example team"))["id"])
assert api("GET", org)["slug"].startswith("example-team")
api("PUT", org, dict(name="Project team"))
other("GET", org, expect=403)

for action in ["revoke", "decline", "accept"]:
    invite = api("POST", org + "/invites", dict(email=guest.email))
    assert api("GET", org + "/invites")[0]["token"] is None
    token = other("GET", "/me/invites")[0]["token"]
    assert token == invite["token"]
    if action == "revoke":
        api("POST", f"/invites/{invite['id']}/revoke")
    else:
        api("POST", f"/invites/{token}/{action}", expect=403)
        other("POST", f"/invites/{token}/{action}")
assert len(api("GET", org + "/members")) == 2
assert other("GET", "/notifications/unread-count") == 3
page = other("GET", "/notifications?size=2&unreadOnly=true")
assert page["totalPages"] == 2 and page["content"][0]["actionPayload"]["inviteToken"] == token
other("PATCH", f"/notifications/{page['content'][0]['id']}/read")
other("PATCH", "/notifications/read-all")
assert other("GET", "/notifications/unread-count") == 0

projects = org + "/projects"
other("POST", projects, dict(name="Invalid"), 403)
project = api("POST", projects, dict(name="Launch"))
p = projects + "/" + str(project["id"])
assert api("GET", projects) == [project]
changes = "/user/changes?orgId=" + org.split("/")[-1]
assert [x["id"] for x in api("GET", changes)["projects"]] == [project["id"]]
assert other("GET", changes)["projects"] == []
assert api("GET", p) == project
api("PUT", p, dict(name="Launch 2"))
other("GET", p, expect=403)
api("POST", p + "/members", dict(userId=guest.uid))
assert len(api("GET", p + "/members")) == 2
api("DELETE", p + f"/members/{owner.uid}", expect=409)
board = other("GET", p + "/board")
columns = api("GET", p + "/columns")
assert len(columns) == 4 and columns[0]["boardId"] == board["id"]
todo, done = columns[0]["id"], columns[-1]["id"]
column = api("POST", p + "/columns", dict(name="Extra"))
col = p + f"/columns/{column['id']}"
api("PUT", col, dict(orderIndex=7, name="Archive"))
other("PUT", col, dict(mappedStatus="DONE"), 403)
assert api("PUT", col, dict(mappedStatus="DONE"))["mappedStatus"] == "DONE"
assert api("GET", changes)["projects"][0]["revision"] > 0
api("DELETE", col)
label = api("POST", p + "/labels", dict(name="Bug", color="#abc"))
label_path = p + f"/labels/{label['id']}"
api("PUT", label_path, dict(color="#abcdef"))
assert api("GET", p + "/labels")[0]["color"] == "#abcdef"
assert api("GET", p + "/sprints/active") is None
sprint = api("POST", p + "/sprints", dict(name="Sprint 1", startDate="2026-05-01"))
sp = p + f"/sprints/{sprint['id']}"
api("PUT", sp, dict(status="ACTIVE", endDate="2026-05-14"))
assert api("GET", p + "/sprints/active")["startDate"] == "2026-05-01"
issues = p + "/issues"
item = api("POST", issues, dict(title="Fix bug", columnId=todo, storyPoints=5,
                               labelIds=[label["id"]], sprintId=sprint["id"], dueDate="2026-05-11"))
i = issues + "/" + str(item["id"])
assert item["labels"][0]["name"] == "Bug" and item["dueDate"] == "2026-05-11"
api("PUT", i, dict(title="Rollback test", labelIds=[999999999]), 404)
assert api("GET", i)["title"] == "Fix bug"
api("PUT", i, dict(assigneeId=guest.uid, priority="HIGH"))
api("PATCH", i + "/move", dict(columnId=done, status="DONE"))
assert api("GET", sp)["pointsDone"] == 5
assert api("GET", issues + "?status=DONE")[0]["id"] == item["id"]
second = api("POST", issues, dict(title="Second issue", columnId=todo))
api("PATCH", issues + f"/{second['id']}/move", dict(columnId=done, afterIssueId=item["id"]))
assert api("GET", issues + f"?columnId={done}")[0]["id"] == second["id"]
task = api("POST", i + "/subtasks", dict(title="Test checklist"))
sub = i + f"/subtasks/{task['id']}"
api("PUT", sub, dict(done=True))
assert api("GET", i + "/subtasks")[0]["done"]
api("DELETE", sub)
comment = other("POST", i + "/comments", dict(body="Ready to ship"))
c = i + f"/comments/{comment['id']}"
assert api("GET", c) == api("GET", i + "/comments")[0]
assert api("GET", "/notifications")["content"][0]["type"] == "ISSUE_COMMENTED"
assert api("GET", p + "/activity?limit=1")[0]["type"] == "ISSUE_COMMENTED"
assert other("GET", "/notifications")["content"][0]["type"] == "ISSUE_ASSIGNED"
api("PUT", c, dict(body="Invalid edit"), 403)
assert other("PUT", c, dict(body="Edited"))["body"] == "Edited"
api("DELETE", c, expect=403)
other("DELETE", c)
s2 = api("POST", p + "/sprints", dict(name="Sprint 2"))
api("PUT", p + f"/sprints/{s2['id']}", dict(status="ACTIVE"))
assert api("GET", p + "/sprints")[1]["status"] == "COMPLETED"
api("DELETE", sp)
api("DELETE", label_path)
updated = api("PUT", i, dict(clearStoryPoints=True, clearDueDate=True))
assert updated["labels"] == [] and updated["storyPoints"] is updated["sprintId"] is updated["dueDate"] is None
if "--team" in sys.argv:
    # Twenty independent sessions share a board. Synchronize each phase so every
    # participant sees the result of the previous batch of concurrent writes.
    team = [Client() for _ in range(18)]
    with ThreadPoolExecutor(max_workers=20) as pool:
        list(pool.map(Client.register, team))
        for client in team:
            invite = api("POST", org + "/invites", dict(email=client.email))
            client.call("POST", "/invites/" + invite["token"] + "/accept")
            api("POST", p + "/members", dict(userId=client.uid))
        team.extend([owner, guest])

        def create_card(client):
            return client.call("POST", issues, dict(title=f"Work {client.uid}", columnId=todo))

        def collaborate(client):
            client.call("POST", i + "/comments", dict(body=f"Review {client.uid}"))
            client.call("PATCH", issues + f"/{cards[client.uid]}/move", dict(columnId=done, status="DONE"))

        cards = {card["reporterId"]: card["id"] for card in pool.map(create_card, team)}
        assert len(cards) == 20
        assert len({x["orderIndex"] for x in api("GET", issues + f"?columnId={todo}")}) == 20
        list(pool.map(collaborate, team))
    moved = api("GET", issues + f"?columnId={done}&status=DONE")
    assert set(cards.values()).issubset({card["id"] for card in moved})
    assert len(moved) == len({card["orderIndex"] for card in moved})
    assert {x["body"] for x in api("GET", i + "/comments")} == {f"Review {c.uid}" for c in team}
    print("Passed concurrent board and comment checks with 20 accounts.")

second_path = issues + "/" + str(second["id"])
assert api("PUT", i, dict(kind="Bug", parentId=second["id"]))["kind"] == "Bug"
api("PUT", second_path, dict(blockerId=item["id"]), 409)
api("PUT", i, dict(blockerId=item["id"]), 409)
assert api("PUT", i, dict(parentId=0, archived=True))["parentId"] is None
assert api("GET", issues + "?archived=true")[0]["id"] == item["id"]
assert not any(row["id"] == item["id"] for row in api("GET", issues))
api("PUT", i, dict(archived=False))
files = i + "/files"
api("POST", files, dict(name="bad/file", content="aGk="), 400)
file = api("POST", files, dict(name="test.txt", content="aGk="))
assert other("GET", files)[0]["size"] == 2
file_url = files + "/" + str(file["id"])
assert other("GET", file_url)["content"] == "aGk="
other("DELETE", file_url, expect=403)
other("GET", second_path + f"/files/{file['id']}", expect=404)
api("DELETE", file_url)
hours = i + "/hours"
api("POST", hours, dict(minutes=0), 400)
hour = api("POST", hours, dict(minutes=45, note="Test"))
assert other("GET", hours)[0]["minutes"] == 45
entry = hours + "/" + str(hour["id"])
other("DELETE", entry, expect=403)
api("DELETE", entry)
csv_path = p + "/csv"
data = dict(csv="title,type,priority\nRelease,Story,HIGH\n=1+2,Bug,LOW")
other("POST", csv_path, data, 403)
api("POST", csv_path, dict(csv="title\nValid row\nX"), 400)
assert api("POST", csv_path, dict(**data, preview=True))["count"] == 2
assert "Release" not in api("GET", csv_path)["csv"]
assert api("POST", csv_path, data)["count"] == 2
assert "'=1+2" in api("GET", csv_path)["csv"]
planning = p + "/planning"
def option(category, name, detail="", **kwargs):
    return api("POST", planning, dict(category=category, name=name, detail=detail, **kwargs))

other("POST", planning, dict(category="field", name="Unauthorized", detail="Text"), 403)
custom = option("field", "Effort", "Number")
milestone = option("milestone", "Go live", target="2030-03-17")
saved = option("view", "My bugs", "q=bugs")
assert saved not in other("GET", planning)
other("DELETE", planning + "/" + str(saved["id"]), expect=403)
api("PUT", i, dict(startOn="2030-04-01", dueDate="2030-03-01"), 400)
api("PUT", i, dict(customValues={str(custom["id"]): "bad"}), 400)
api("PUT", i, dict(milestoneId=saved["id"]), 400)
api("PUT", i, dict(collaboratorIds=[999999999]), 400)
planned = api("PUT", i, dict(startOn="2030-03-01", dueDate="2030-03-10", milestoneId=milestone["id"],
              customValues={str(custom["id"]): "4.5"}, collaboratorIds=[owner.uid],
              repeatEvery="week", nextRun="2099-01-01"))
assert planned["collaboratorIds"] == [owner.uid] and planned["nextRun"] == "2099-01-01"
assert planned["customValues"][str(custom["id"])] == "4.5" and planned["startOn"] == "2030-03-01"
assert api("GET", i + "/links") == []
for obj in [custom, milestone, saved]:
    api("DELETE", planning + "/" + str(obj["id"]))
planned = api("PUT", i, dict(repeatEvery=""))
assert not planned["customValues"] and planned["milestoneId"] is None and planned["nextRun"] is None
option("rule", "Urgent alert", "urgent:notify admins")
api("PUT", i, dict(priority="HIGHEST"))
assert api("GET", "/notifications")["content"][0]["message"].startswith("Urgent alert")
seeded = api("POST", projects, dict(name="Sample project", template="demo"))
sample = projects + "/" + str(seeded["id"])
assert len(api("GET", sample + "/issues")) == 6
api("DELETE", sample)
api("DELETE", p + f"/members/{guest.uid}")
assert api("GET", i)["assigneeId"] is None
other("GET", i, expect=403)
member = org + f"/members/{guest.uid}"
other("GET", org + "/access-log", expect=403)
api("PUT", member, dict(role="ADMIN"))
other("DELETE", org + f"/members/{owner.uid}", expect=403)
api("PUT", member, dict(role="OWNER"))
other("PUT", org + f"/members/{owner.uid}", dict(role="OWNER"))
api("DELETE", member)
assert api("GET", org + "/access-log")[0]["action"] == "removed"
other("GET", org, expect=403)
api("DELETE", p)
api("DELETE", org)
other("DELETE", guest.org)
other("DELETE", "/user", expect=204)

api("POST", "/user/logout-all")
api("GET", "/user", expect=401)
paths = api("GET", "/v3/api-docs")["paths"]
for path, methods in paths.items():
    if path in ("/auth/code", "/auth/reset"):
        continue  # success paths require the mail relay in installation.py
    for method in methods:
        pattern = re.sub(r"\{[^}]+\}", "[^/]+", path)
        assert any(m == method and re.fullmatch(pattern, url) for m, url in visited), (method, path)
print("Passed non-SMTP API operations and negative checks.")
