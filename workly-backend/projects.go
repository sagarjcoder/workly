package main

import (
	"regexp"
	"strconv"
	"strings"

	"golang.org/x/text/unicode/norm"
)

var separators = regexp.MustCompile("[^a-zA-Z0-9]+")

func slug(name, fallback string) string {
	s := strings.Trim(separators.ReplaceAllString(norm.NFKD.String(name), "-"), "-")
	if s == "" {
		return fallback
	}
	return strings.ToLower(s)
}

func (r *request) newOrg(user int64, name string) object {
	base := slug(name, "org")
	for n := 1; ; n++ {
		key := base
		if n > 1 {
			key += "-" + strconv.Itoa(n)
		}
		rows := r.rows("INSERT INTO organizations(name,slug,created_at) VALUES($1,$2,now()) ON CONFLICT(slug) DO NOTHING RETURNING id,name,slug,created_at", name, key)
		if len(rows) == 0 {
			continue
		}
		org := rows[0]
		r.exec("INSERT INTO org_members(org_id,user_id,role,created_at) VALUES($1,$2,'OWNER',now())", org["id"], user)
		return org
	}
}

func (r *request) organizations() any {
	var in struct {
		Name string
		Demo bool
	}
	switch r.Method {
	case "POST":
		r.decode(&in)
		org := r.newOrg(r.user, field(in.Name, 2, 80))
		r.org = org["id"].(int64)
		if in.Demo {
			r.createProject("Spring launch", "demo")
			r.createProject("Operations", "operations")
		}
		return org
	case "PUT":
		r.admin()
		r.decode(&in)
		r.exec("UPDATE organizations SET name=$1 WHERE id=$2", field(in.Name, 2, 80), r.org)
	case "DELETE":
		require(r.role == "OWNER", 403, "Only the owner can delete this organization")
		r.one("SELECT id FROM organizations WHERE id=$1 FOR UPDATE", r.org)
		for _, p := range r.rows("SELECT id FROM projects WHERE org_id=$1 ORDER BY id FOR UPDATE", r.org) {
			r.deleteProject(p["id"].(int64))
		}
		r.exec("DELETE FROM invites WHERE org_id=$1", r.org)
		r.exec("DELETE FROM org_members WHERE org_id=$1", r.org)
		r.exec("DELETE FROM organizations WHERE id=$1", r.org)
		return nil
	}
	if r.org == 0 {
		return r.rows("SELECT o.id,o.name,o.slug,o.created_at FROM organizations o JOIN org_members m ON m.org_id=o.id WHERE m.user_id=$1 ORDER BY m.id", r.user)
	}
	return r.one("SELECT id,name,slug,created_at FROM organizations WHERE id=$1", r.org)
}

const projectFields = "id,org_id,name,slug,created_at,updated_at"

func (r *request) projects() any {
	var in struct{ Name, Template string }
	switch r.Method {
	case "POST":
		r.admin()
		r.decode(&in)
		return r.createProject(in.Name, in.Template)
	case "PUT":
		r.decode(&in)
		r.exec("UPDATE projects SET name=$1,updated_at=now() WHERE id=$2", field(in.Name, 2, 120), r.project)
	case "DELETE":
		r.deleteProject(r.project)
		return nil
	}
	if r.project == 0 {
		return r.rows("SELECT "+projectFields+" FROM projects WHERE org_id=$1 AND id IN (SELECT project_id FROM project_members WHERE user_id=$2) ORDER BY id", r.org, r.user)
	}
	return r.one("SELECT "+projectFields+" FROM projects WHERE id=$1", r.project)
}

// Legacy foreign keys have no cascading deletes. Remove children in dependency order.
func (r *request) deleteProject(id int64) {
	for _, q := range []string{
		"DELETE FROM notifications WHERE issue_id IN (SELECT id FROM issues WHERE project_id=$1) OR comment_id IN (SELECT c.id FROM comments c JOIN issues i ON i.id=c.issue_id WHERE i.project_id=$1)",
		"DELETE FROM activities WHERE project_id=$1",
		"DELETE FROM comments WHERE issue_id IN (SELECT id FROM issues WHERE project_id=$1)",
		"DELETE FROM subtasks WHERE issue_id IN (SELECT id FROM issues WHERE project_id=$1)",
		"DELETE FROM issue_labels WHERE issue_id IN (SELECT id FROM issues WHERE project_id=$1)",
		"DELETE FROM issues WHERE project_id=$1",
		"DELETE FROM labels WHERE project_id=$1",
		"DELETE FROM sprints WHERE project_id=$1",
		"DELETE FROM columns WHERE board_id IN (SELECT id FROM boards WHERE project_id=$1)",
		"DELETE FROM boards WHERE project_id=$1",
		"DELETE FROM project_members WHERE project_id=$1",
		"DELETE FROM projects WHERE id=$1",
	} {
		r.exec(q, id)
	}
}

func (r *request) members() any {
	const fields = "SELECT m.id,m.user_id,u.name user_name,u.email user_email,m.role,m.created_at FROM "
	if r.project == 0 {
		return r.rows(fields+"org_members m JOIN users u ON u.id=m.user_id WHERE org_id=$1 ORDER BY m.id", r.org)
	}
	switch r.Method {
	case "POST":
		in := struct {
			UserID int64
			Role   string
		}{Role: "MEMBER"}
		r.decode(&in)
		require(r.exists("SELECT 1 FROM org_members WHERE user_id=$1 AND org_id=$2", in.UserID, r.org), 409, "User is not an organization member")
		r.exec("INSERT INTO project_members(project_id,user_id,role,created_at) VALUES($1,$2,$3,now())", r.project, in.UserID, choice(in.Role, "ADMIN", "MEMBER"))
		return nil
	case "DELETE":
		id := r.id("userId")
		role := r.one("SELECT role FROM project_members WHERE project_id=$1 AND user_id=$2", r.project, id)["role"]
		require(role != "ADMIN" || r.exists("SELECT 1 FROM project_members WHERE project_id=$1 AND user_id<>$2 AND role='ADMIN'", r.project, id), 409, "Cannot remove the last project admin")
		r.exec("UPDATE issues SET assignee_user_id=NULL,updated_at=now() WHERE project_id=$1 AND assignee_user_id=$2", r.project, id)
		r.exec("DELETE FROM notifications WHERE user_id=$1 AND issue_id IN (SELECT id FROM issues WHERE project_id=$2)", id, r.project)
		r.exec("DELETE FROM project_members WHERE project_id=$1 AND user_id=$2", r.project, id)
		return nil
	}
	return r.rows(fields+"project_members m JOIN users u ON u.id=m.user_id WHERE project_id=$1 ORDER BY m.id", r.project)
}

func (r *request) createProject(name, template string) object {
	name = field(name, 2, 120)
	r.one("SELECT id FROM organizations WHERE id=$1 FOR UPDATE", r.org)
	base := slug(name, "project")
	key := base
	for i := 2; r.exists("SELECT id FROM projects WHERE org_id=$1 AND slug=$2", r.org, key); i++ {
		key = base + "-" + strconv.Itoa(i)
	}
	p := r.one(`INSERT INTO projects(name,org_id,slug,created_by_user_id,created_at,updated_at)
    VALUES($1,$2,$3,$4,now(),now()) RETURNING `+projectFields, name, r.org, key, r.user)
	r.exec("INSERT INTO project_members(project_id,user_id,role,created_at) VALUES($1,$2,'ADMIN',now())", p["id"], r.user)
	board := r.one("INSERT INTO boards(project_id,created_at,updated_at) VALUES($1,now(),now()) RETURNING id", p["id"])
	for i, label := range []string{"TO DO", "IN PROGRESS", "IN REVIEW", "DONE"} {
		r.exec("INSERT INTO columns(board_id,name,order_index,created_at,updated_at) VALUES($1,$2,$3,now(),now())", board["id"], label, i)
	}
	if template != "" {
		r.project = p["id"].(int64)
		r.seed(template)
	}
	return p
}
