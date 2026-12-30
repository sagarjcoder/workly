package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"runtime/debug"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

type object = map[string]any
type request struct {
	*app
	*http.Request
	tx                        pgx.Tx
	cookie                    *http.Cookie
	user, org, project, issue int64
	email, role               string
}

// Bound concurrent base64 decoding and response buffers on the small VM.
var transferSlots = make(chan struct{}, 2)

type endpoint func(*request) any

func (a *app) routes(mux *http.ServeMux) {
	route := func(pattern string, fn endpoint) { mux.HandleFunc(pattern, a.wrap(fn)) }
	mux.HandleFunc("GET /server/brand", a.brand)
	route("GET /user/changes", (*request).changes)
	route("GET /auth/options", (*request).options)
	route("POST /auth/code", (*request).issueCode)
	route("POST /auth/reset", (*request).resetPassword)
	route("POST /user/logout-all", (*request).logoutAll)
	route("POST /auth/register", (*request).register)
	route("POST /auth/login", (*request).login)
	route("POST /auth/logout", (*request).logout)
	route("POST /auth/refresh", (*request).refreshSession)
	route("POST /user", (*request).register)
	route("GET /user", (*request).profile)
	route("PUT /user", (*request).profile)
	route("DELETE /user", (*request).profile)
	route("GET /orgs", (*request).organizations)
	route("POST /orgs", (*request).organizations)
	const org = "/orgs/{orgId}"
	const project = org + "/projects/{projectId}"
	const issue = project + "/issues/{issueId}"
	route("GET "+org, (*request).organizations)
	route("PUT "+org, (*request).organizations)
	route("DELETE "+org, (*request).organizations)
	route("PUT "+org+"/members/{userId}", (*request).manageMember)
	route("DELETE "+org+"/members/{userId}", (*request).manageMember)
	route("GET "+org+"/access-log", (*request).accessLog)
	route("GET "+org+"/members", (*request).members)
	route("GET "+org+"/invites", (*request).invites)
	route("POST "+org+"/invites", (*request).invites)
	route("GET /me/invites", (*request).myInvites)
	route("POST /invites/{inviteId}/revoke", (*request).revoke)
	route("POST /invites/{token}/accept", (*request).respond)
	route("POST /invites/{token}/decline", (*request).respond)
	route("GET "+org+"/projects", (*request).projects)
	route("POST "+org+"/projects", (*request).projects)
	route("GET "+project, (*request).projects)
	route("PUT "+project, (*request).projects)
	route("DELETE "+project, (*request).projects)
	route("GET "+project+"/members", (*request).members)
	route("POST "+project+"/members", (*request).members)
	route("DELETE "+project+"/members/{userId}", (*request).members)
	route("GET "+project+"/board", (*request).board)
	route("GET "+project+"/columns", (*request).columns)
	route("POST "+project+"/columns", (*request).columns)
	route("PUT "+project+"/columns/{columnId}", (*request).columns)
	route("DELETE "+project+"/columns/{columnId}", (*request).columns)
	route("GET "+project+"/labels", (*request).labels)
	route("POST "+project+"/labels", (*request).labels)
	route("PUT "+project+"/labels/{labelId}", (*request).labels)
	route("DELETE "+project+"/labels/{labelId}", (*request).labels)
	route("GET "+project+"/sprints", (*request).sprints)
	route("POST "+project+"/sprints", (*request).sprints)
	route("GET "+project+"/sprints/active", (*request).sprints)
	route("GET "+project+"/sprints/{sprintId}", (*request).sprints)
	route("PUT "+project+"/sprints/{sprintId}", (*request).sprints)
	route("DELETE "+project+"/sprints/{sprintId}", (*request).sprints)
	route("GET "+project+"/issues", (*request).issues)
	route("POST "+project+"/issues", (*request).issues)
	route("GET "+issue, (*request).issues)
	route("PUT "+issue, (*request).issues)
	route("PATCH "+issue+"/move", (*request).move)
	route("GET "+issue+"/files", (*request).files)
	route("POST "+issue+"/files", (*request).files)
	route("GET "+issue+"/files/{fileId}", (*request).files)
	route("DELETE "+issue+"/files/{fileId}", (*request).files)
	route("GET "+issue+"/hours", (*request).hours)
	route("POST "+issue+"/hours", (*request).hours)
	route("DELETE "+issue+"/hours/{entryId}", (*request).hours)
	route("GET "+project+"/planning", (*request).planning)
	route("POST "+project+"/planning", (*request).planning)
	route("DELETE "+project+"/planning/{itemId}", (*request).planning)
	route("GET "+issue+"/links", (*request).links)
	route("GET "+project+"/csv", (*request).csv)
	route("POST "+project+"/csv", (*request).csv)
	route("PUT "+issue+"/comments/{commentId}", (*request).comments)
	route("GET "+issue+"/comments", (*request).comments)
	route("POST "+issue+"/comments", (*request).comments)
	route("GET "+issue+"/comments/{commentId}", (*request).comments)
	route("DELETE "+issue+"/comments/{commentId}", (*request).comments)
	route("GET "+issue+"/subtasks", (*request).subtasks)
	route("POST "+issue+"/subtasks", (*request).subtasks)
	route("PUT "+issue+"/subtasks/{subtaskId}", (*request).subtasks)
	route("DELETE "+issue+"/subtasks/{subtaskId}", (*request).subtasks)
	route("GET "+project+"/activity", (*request).activity)
	route("GET /notifications", (*request).notifications)
	route("GET /notifications/unread-count", (*request).unread)
	route("PATCH /notifications/{id}/read", (*request).markRead)
	route("PATCH /notifications/read-all", (*request).markRead)
}

// Abort only the current request. All handlers run in one transaction and
// response headers (including rotated cookies) are sent only after commit.
type failure struct {
	status  int
	message string
}

func require(ok bool, status int, message string) {
	if !ok {
		panic(failure{status, message})
	}
}

func check(err error) {
	if err == nil {
		return
	}
	var pg *pgconn.PgError
	if errors.As(err, &pg) {
		switch pg.Code {
		case "23505":
			panic(failure{409, "Already exists"})
		case "23503":
			panic(failure{409, "This record is still in use"})
		case "23514", "23502", "22001", "22003", "22007", "22008", "22P02":
			panic(failure{400, "Invalid field value"})
		}
	}
	log.Printf("Database or request failure: %v", err)
	panic(failure{500, "Internal server error"})
}

func (a *app) wrap(fn endpoint) http.HandlerFunc {
	return func(w http.ResponseWriter, h *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		defer func() {
			if v := recover(); v != nil {
				e, ok := v.(failure)
				if !ok {
					log.Printf("Unexpected failure: %v\n%s", v, debug.Stack())
					e = failure{500, "Internal server error"}
				}
				w.WriteHeader(e.status)
				json.NewEncoder(w).Encode(object{"message": e.message, "status": e.status})
			}
		}()
		ctx, cancel := context.WithTimeout(h.Context(), 20*time.Second)
		defer cancel()
		if strings.Contains(h.Pattern, "/files") || strings.HasSuffix(h.Pattern, "/csv") {
			select {
			case transferSlots <- struct{}{}:
				defer func() { <-transferSlots }()
			case <-ctx.Done():
				panic(failure{503, "Transfers busy. Retry shortly."})
			}
		}
		var limit int64 = 2 << 20
		if h.Method == "POST" && strings.HasSuffix(h.URL.Path, "/files") {
			limit = 5 << 20
		}
		h.Body = http.MaxBytesReader(w, h.Body, limit)
		r := &request{app: a, Request: h.WithContext(ctx)}
		var data any
		err := pgx.BeginFunc(ctx, a.db, func(tx pgx.Tx) error {
			r.tx = tx
			if !strings.HasPrefix(h.URL.Path, "/auth/") {
				r.authenticate()
				r.authorize()
			}
			data = fn(r)
			if h.Method != "GET" && h.Method != "HEAD" && r.org != 0 && !strings.HasSuffix(h.Pattern, "/changes") {
				r.exec("INSERT INTO audit_events(actor_id,org_id,project_id,issue_id,action) VALUES($1,$2,$3,$4,$5)", r.user, r.org, r.project, r.issue, h.Pattern)
			}
			if r.project != 0 && h.Method != "GET" && h.Method != "HEAD" {
				r.exec("UPDATE projects SET revision=revision+1 WHERE id=$1", r.project)
			}
			return nil
		})
		check(err)
		if r.cookie != nil {
			http.SetCookie(w, r.cookie)
		}
		if h.URL.Path == "/auth/logout" || (h.URL.Path == "/user" && h.Method == "DELETE") {
			w.WriteHeader(204)
			return
		}
		if data != nil {
			json.NewEncoder(w).Encode(data)
		}
	}
}

func (r *request) authorize() {
	if r.PathValue("orgId") == "" {
		return
	}
	r.org = r.id("orgId")
	// Serialize role changes and project administration before checking the role.
	if r.Method != "GET" && r.Method != "HEAD" {
		if r.PathValue("projectId") == "" {
			require(r.exists("SELECT id FROM organizations WHERE id=$1 FOR UPDATE", r.org), 403, "Not an organization member")
		} else {
			require(r.exists("SELECT id FROM organizations WHERE id=$1 FOR SHARE", r.org), 403, "Not an organization member")
		}
	}
	member := r.rows("SELECT role FROM org_members WHERE org_id=$1 AND user_id=$2", r.org, r.user)
	require(len(member) > 0, 403, "Not an organization member")
	r.role = member[0]["role"].(string)
	if r.PathValue("projectId") == "" {
		return
	}
	r.project = r.id("projectId")
	// Serialize project mutations (rank changes, sprint activation and membership).
	sql := "SELECT id FROM projects WHERE id=$1 AND org_id=$2"
	if r.Method != "GET" && r.Method != "HEAD" {
		sql += " FOR UPDATE"
	}
	r.one(sql, r.project, r.org)
	projectAdminAction := strings.HasSuffix(r.Pattern, "/{projectId}") || strings.Contains(r.Pattern, "/members")
	if r.Method != "GET" && r.Method != "HEAD" && projectAdminAction {
		r.admin()
		return
	}
	require(r.exists("SELECT 1 FROM project_members WHERE project_id=$1 AND user_id=$2", r.project, r.user), 403, "Not a project member")
	if r.PathValue("issueId") != "" {
		r.issue = r.id("issueId")
		r.one("SELECT id FROM issues WHERE id=$1 AND project_id=$2", r.issue, r.project)
	}
}

// One small poll per visible workspace. Only expose projects the caller can open.
func (r *request) changes() any {
	org := parseID(r.URL.Query().Get("orgId"))
	return object{"unread": r.unread(), "projects": r.rows(`SELECT p.id,p.revision FROM projects p
    JOIN project_members m ON m.project_id=p.id JOIN org_members o ON o.user_id=m.user_id AND o.org_id=p.org_id
    WHERE m.user_id=$1 AND p.org_id=$2 ORDER BY p.id`, r.user, org),
		"members": r.rows("SELECT id,role FROM org_members WHERE org_id=$1 AND EXISTS(SELECT 1 FROM org_members WHERE user_id=$2 AND org_id=$1) ORDER BY id", org, r.user)}
}

func (r *request) admin() {
	require(r.role == "ADMIN" || r.role == "OWNER", 403, "Organization administrator required")
}

func (r *request) exec(query string, args ...any) int64 {
	tag, err := r.tx.Exec(r.Context(), query, args...)
	check(err)
	return tag.RowsAffected()
}

func (r *request) rows(query string, args ...any) []object {
	rows, err := r.tx.Query(r.Context(), query, args...)
	check(err)
	result, err := pgx.CollectRows(rows, pgx.RowToMap)
	check(err)
	for _, row := range result {
		for key, v := range row {
			if !strings.Contains(key, "_") {
				continue
			}
			parts := strings.Split(key, "_")
			for i := 1; i < len(parts); i++ {
				parts[i] = strings.ToUpper(parts[i][:1]) + parts[i][1:]
			}
			row[strings.Join(parts, "")] = v
			delete(row, key)
		}
	}
	return result
}

func (r *request) one(query string, args ...any) object {
	rows := r.rows(query, args...)
	require(len(rows) > 0, 404, "Record not found")
	return rows[0]
}

func (r *request) exists(query string, args ...any) bool { return len(r.rows(query, args...)) > 0 }

func (r *request) decode(dst any) {
	dec := json.NewDecoder(r.Body)
	require(dec.Decode(dst) == nil && dec.Decode(new(any)) == io.EOF, 400, "Invalid JSON request")
}

func parseID(s string) int64 {
	n, err := strconv.ParseInt(s, 10, 64)
	require(err == nil && n > 0, 400, "Invalid ID")
	return n
}

func (r *request) id(name string) int64 { return parseID(r.PathValue(name)) }

func (r *request) param(name string, fallback int) int {
	s := r.URL.Query().Get(name)
	if s == "" {
		return fallback
	}
	i, err := strconv.ParseInt(s, 10, 32)
	require(err == nil, 400, "Invalid "+name)
	return int(i)
}

func field(s string, minLen, maxLen int) string {
	s = strings.TrimSpace(s)
	n := utf8.RuneCountInString(s)
	require(n >= minLen && n <= maxLen, 400, fmt.Sprintf("Expected %d to %d characters", minLen, maxLen))
	return s
}

func optional(s *string, minLen, maxLen int) *string {
	if s != nil {
		*s = field(*s, minLen, maxLen)
	}
	return s
}

func choice(s string, options ...string) string {
	require(slices.Contains(options, s), 400, "Expected one of "+strings.Join(options, ", "))
	return s
}

func date(s *string) *string {
	if s != nil {
		_, err := time.Parse(time.DateOnly, *s)
		require(err == nil, 400, "Expected YYYY-MM-DD")
	}
	return s
}
