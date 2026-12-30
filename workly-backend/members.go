package main

func (r *request) accessLog() any {
	r.admin()
	return r.rows(`SELECT l.id,l.action,l.created_at,a.name actor,m.name member FROM access_log l
 LEFT JOIN users a ON a.id=l.actor_id LEFT JOIN users m ON m.id=l.member_id
 WHERE l.org_id=$1 ORDER BY l.id DESC LIMIT 100`, r.org)
}

func (r *request) manageMember() any {
	id := r.id("userId")
	require(id != r.user, 409, "Ask another administrator to change your access.")
	r.one("SELECT id FROM organizations WHERE id=$1 FOR UPDATE", r.org)
	// Recheck both roles after acquiring the organization lock.
	actor := r.one("SELECT role FROM org_members WHERE org_id=$1 AND user_id=$2", r.org, r.user)["role"]
	member := r.one("SELECT role FROM org_members WHERE org_id=$1 AND user_id=$2", r.org, id)["role"]
	require(actor == "OWNER" || (actor == "ADMIN" && member == "MEMBER" && r.Method == "DELETE"), 403, "Only the owner can manage administrator access.")
	require(member != "OWNER", 409, "Cannot remove another owner.")
	action := "removed"
	if r.Method == "DELETE" {
		for _, p := range r.rows("SELECT id FROM projects WHERE org_id=$1 ORDER BY id FOR UPDATE", r.org) {
			project := p["id"]
			r.exec("UPDATE projects SET revision=revision+1 WHERE id=$1", project)
			r.exec("UPDATE issues SET assignee_user_id=NULL,updated_at=now() WHERE project_id=$1 AND assignee_user_id=$2", project, id)
			if r.exec("DELETE FROM project_members WHERE project_id=$1 AND user_id=$2", project, id) > 0 && !r.exists("SELECT 1 FROM project_members WHERE project_id=$1 AND role='ADMIN'", project) {
				r.exec("INSERT INTO project_members(project_id,user_id,role,created_at) VALUES($1,$2,'ADMIN',now()) ON CONFLICT(project_id,user_id) DO UPDATE SET role='ADMIN'", project, r.user)
			}
		}
		r.exec("DELETE FROM notifications WHERE user_id=$1 AND issue_id IN (SELECT i.id FROM issues i JOIN projects p ON p.id=i.project_id WHERE p.org_id=$2)", id, r.org)
		r.exec("DELETE FROM org_members WHERE org_id=$1 AND user_id=$2", r.org, id)
	} else {
		var in struct{ Role string }
		r.decode(&in)
		action = choice(in.Role, "ADMIN", "MEMBER", "OWNER")
		if action == "OWNER" {
			r.exec("UPDATE org_members SET role='ADMIN' WHERE org_id=$1 AND user_id=$2", r.org, r.user)
		}
		r.exec("UPDATE org_members SET role=$1 WHERE org_id=$2 AND user_id=$3", action, r.org, id)
	}
	r.exec("INSERT INTO access_log(org_id,actor_id,member_id,action) VALUES($1,$2,$3,$4)", r.org, r.user, id, action)
	return object{"ok": true}
}
