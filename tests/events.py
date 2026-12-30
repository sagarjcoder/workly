"""Runs only against the isolated worklyplatformqa stack. All webhooks stay on its Docker network."""
import hashlib
import hmac
import json
import os
import secrets
import subprocess
import time
from urllib.request import Request, urlopen
from urllib.error import HTTPError

base = "http://127.0.0.1:18420"
stack = ["docker", "compose", "-p", "worklyplatformqa"]
env = dict(os.environ, WORKLY_SETUP="off", WORKLY_BIND="127.0.0.1", WORKLY_PORT="18420")
key = secrets.token_hex(32)
headers = {"Content-Type":"application/json"}


def send(path, data=None, additional=None, expected=200):
    req = Request(base + path, json.dumps(data).encode() if data is not None else None,
                  headers={**headers, **(additional or {})})
    try:
        res = urlopen(req, timeout=15)
    except HTTPError as e:
        res = e
    assert res.status == expected, (path, res.status)
    return json.loads(res.read()) if res.status == 200 else None


def configure(extra):
    subprocess.run(stack + ["up", "--no-build", "--no-deps", "-d", "--wait", "backend"],
                   check=True, env={**env, **extra})


owner = send("/auth/register", dict(name="Events", orgName="Demo", email=secrets.token_hex(9)+"@example.test",
                                    password=secrets.token_urlsafe(18)))
headers["Authorization"] = "Bearer " + owner["accessToken"]
projects = "/orgs/" + str(owner["organizationId"]) + "/projects"
pid = str(send(projects, dict(name="Hooks"))["id"])
p = projects + "/" + pid
col = send(p + "/columns")[0]["id"]
send(p + "/planning", dict(name="Release changes", category="rule", detail="merged:finish"))
config = dict(WORKLY_GIT_SECRET=key, WORKLY_GIT_PROJECT=pid,
              WORKLY_GIT_PROVIDER="github", WORKLY_WEBHOOK_PROJECT=pid,
              WORKLY_WEBHOOK_URL="http://workly-qa-events:9044/", WORKLY_WEBHOOK_PRIVATE_HTTP="true",
              WORKLY_WEBHOOK_SECRET=key)
code = """
const http = require('node:http'), fs = require('node:fs'), crypto = require('node:crypto');
http.createServer((req, res) => {
 let s='';
 req.on('data', b => s+=b);
 req.on('end', () => {
 const sig='sha256='+crypto.createHmac('sha256',process.env.TEST_SECRET).update(s).digest('hex');
 if(sig!==req.headers['x-workly-signature']) {res.writeHead(400);return res.end()}
 fs.appendFileSync('/tmp/events', JSON.parse(s).event+'\\n');
 res.end('ok')
 })
}).listen(9044)
"""
subprocess.run(["docker","run","-d","--rm","--network","worklyplatformqa_default","--name","workly-qa-events",
                "-e","TEST_SECRET","--entrypoint","node","worklyplatformqa-frontend","-e",code],
               env=dict(os.environ, TEST_SECRET=key), check=True)
try:
    configure(config)
    issue = send(p + "/issues",dict(title="Signed merge", columnId=col))
    issuepath = p + "/issues/" + str(issue["id"])
    ref = "WRK-" + str(issue["id"])
    body = {"pull_request":{"title":"Merge " + ref, "merged":True, "html_url":"https://example.test/pr/1"}}
    send("/hooks/git", body, expected=403)
    signature = "sha256=" + hmac.new(key.encode(), json.dumps(body).encode(), hashlib.sha256).hexdigest()
    for _ in range(2):
        send("/hooks/git", body, {"X-Hub-Signature-256":signature, "X-GitHub-Event":"pull_request"},204)
    assert len(send(issuepath + "/links")) == 1
    assert send(issuepath)["status"] == "DONE"
    for _ in range(35):
        events = subprocess.run(["docker","exec","workly-qa-events","cat","/tmp/events"],
                                capture_output=True,text=True).stdout.splitlines()
        if sorted(events)==["completed","created","merged"]:
            break
        time.sleep(1)
    assert sorted(events)==["completed","created","merged"], events
    configure(dict(config, WORKLY_GIT_PROVIDER="gitlab"))
    send("/hooks/git", {"commits":[dict(message=ref + " testing", url="https://example.test/commit/1")]},
         {"X-Gitlab-Token":key},204)
    assert len(send(issuepath + "/links")) == 2
    print("Signed events, duplicate handling, merge rule and GitLab links passed")
finally:
    configure({})
    subprocess.run(["docker","stop","workly-qa-events"],check=True)
