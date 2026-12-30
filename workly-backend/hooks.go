package main

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

func idText(id int64) string { return strconv.FormatInt(id, 10) }
func signature(key string, body []byte) string {
	h := hmac.New(sha256.New, []byte(key))
	h.Write(body)
	return "sha256=" + hex.EncodeToString(h.Sum(nil))
}

// Only server operators choose destinations. Project text never controls the URL.
func (a *app) dispatch(ctx context.Context) {
	endpoint := os.Getenv("WORKLY_WEBHOOK_URL")
	u, err := url.Parse(endpoint)
	if err != nil || u.Hostname() == "" || u.User != nil || (u.Scheme != "https" && !(u.Scheme == "http" && os.Getenv("WORKLY_WEBHOOK_PRIVATE_HTTP") == "true")) {
		return
	}
	for range 10 {
		var id int64
		var body []byte
		err = a.db.QueryRow(ctx, `UPDATE delivery_queue SET due=now()+interval '90 seconds',attempts=attempts+1 WHERE id=(
     SELECT q.id FROM delivery_queue q JOIN issues i ON i.id=q.issue_id WHERE i.project_id::text=$1 AND q.attempts<5 AND q.due<=now() ORDER BY q.id LIMIT 1 FOR UPDATE OF q SKIP LOCKED)
     RETURNING id,payload`, os.Getenv("WORKLY_WEBHOOK_PROJECT")).Scan(&id, &body)
		if err != nil {
			return
		}
		format := os.Getenv("WORKLY_WEBHOOK_FORMAT")
		if format == "slack" || format == "teams" {
			var payload struct {
				Event, Title   string
				Issue, Project int64
			}
			if json.Unmarshal(body, &payload) != nil {
				continue
			}
			title := strings.NewReplacer("<", "‹", ">", "›", "@", "＠").Replace(payload.Title)
			text := fmt.Sprintf("WRK-%d · %s · %s", payload.Issue, payload.Event, title)
			body, _ = json.Marshal(object{"text": text})
		}
		req, err := http.NewRequestWithContext(ctx, "POST", endpoint, bytes.NewReader(body))
		if err != nil {
			return
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-Workly-Delivery", idText(id))
		if key := os.Getenv("WORKLY_WEBHOOK_SECRET"); key != "" {
			req.Header.Set("X-Workly-Signature", signature(key, body))
		}
		client := http.Client{Timeout: 5 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
		res, err := client.Do(req)
		if err != nil {
			return
		}
		res.Body.Close()
		if res.StatusCode < 200 || res.StatusCode >= 300 {
			return
		}
		a.db.Exec(ctx, "DELETE FROM delivery_queue WHERE id=$1", id)
	}
}

func (r *request) links() any {
	return r.rows("SELECT id,label,url,merged,created_at FROM issue_commits WHERE issue_id=$1 ORDER BY id DESC LIMIT 50", r.issue)
}

type changeLink struct {
	Label, URL string
	Merged     bool
}

var ticket = regexp.MustCompile(`(?i)\bWRK-([1-9][0-9]{0,17})\b`)

func (a *app) receiveChange(w http.ResponseWriter, req *http.Request) {
	secret := os.Getenv("WORKLY_GIT_SECRET")
	project, err := strconv.ParseInt(os.Getenv("WORKLY_GIT_PROJECT"), 10, 64)
	provider := os.Getenv("WORKLY_GIT_PROVIDER")
	if len(secret) < 32 || project <= 0 || err != nil || (provider != "github" && provider != "gitlab") {
		http.NotFound(w, req)
		return
	}
	raw, err := io.ReadAll(http.MaxBytesReader(w, req.Body, 2<<20))
	if err != nil {
		http.Error(w, "Invalid payload", 400)
		return
	}
	if (provider == "github" && !hmac.Equal([]byte(signature(secret, raw)), []byte(req.Header.Get("X-Hub-Signature-256")))) ||
		(provider == "gitlab" && !hmac.Equal([]byte(secret), []byte(req.Header.Get("X-Gitlab-Token")))) {
		http.Error(w, "Authentication failed", 403)
		return
	}
	var msg struct {
		Commits []struct{ Message, URL string }
		Pull    struct {
			Title  string
			URL    string `json:"html_url"`
			Merged bool
		} `json:"pull_request"`
		Merge struct{ Title, URL, State string } `json:"object_attributes"`
	}
	if json.Unmarshal(raw, &msg) != nil {
		http.Error(w, "Invalid event", 400)
		return
	}
	var links []changeLink
	if provider == "github" && req.Header.Get("X-GitHub-Event") == "pull_request" {
		links = append(links, changeLink{msg.Pull.Title, msg.Pull.URL, msg.Pull.Merged})
	}
	if provider == "gitlab" && req.Header.Get("X-Gitlab-Event") == "Merge Request Hook" {
		links = append(links, changeLink{msg.Merge.Title, msg.Merge.URL, msg.Merge.State == "merged"})
	}
	for _, c := range msg.Commits {
		links = append(links, changeLink{c.Message, c.URL, false})
	}
	if len(links) > 500 {
		http.Error(w, "Too many links", 400)
		return
	}
	ctx, cancel := context.WithTimeout(req.Context(), 10*time.Second)
	defer cancel()
	defer func() {
		if recover() != nil {
			http.Error(w, "Event could not be recorded", 500)
		}
	}()
	err = pgx.BeginFunc(ctx, a.db, func(tx pgx.Tx) error {
		r := request{app: a, Request: req.WithContext(ctx), tx: tx, project: project}
		r.org = r.one("SELECT org_id FROM projects WHERE id=$1 FOR UPDATE", project)["orgId"].(int64)
		changed := false
		for _, link := range links {
			u, err := url.Parse(link.URL)
			if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || len(link.URL) > 1500 || len(link.Label) > 10000 {
				continue
			}
			for _, match := range ticket.FindAllStringSubmatch(link.Label, 10) {
				r.issue = parseID(match[1])
				if r.exec(`INSERT INTO issue_commits(issue_id,label,url,merged)
         SELECT id,left($2,240),$3,$4 FROM issues WHERE id=$1 AND project_id=$5 AND NOT archived
         ON CONFLICT(issue_id,url) DO UPDATE SET merged=true,label=excluded.label WHERE excluded.merged AND NOT issue_commits.merged`, r.issue, link.Label, link.URL, link.Merged, project) > 0 {
					changed = true
					if link.Merged {
						r.trigger("merged")
					}
				}
			}
		}
		if changed {
			r.exec("UPDATE projects SET revision=revision+1 WHERE id=$1", project)
		}
		return nil
	})
	if err != nil {
		http.Error(w, "Event could not be recorded", 500)
		return
	}
	w.WriteHeader(204)
}
