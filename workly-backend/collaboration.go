package main

import (
	"strings"
	"time"
)

const inviteStatus = "CASE WHEN status='PENDING' AND expires_at<=now() THEN 'EXPIRED' ELSE status END AS status"

func (r *request) invites() any {
	r.admin()
	if r.Method != "POST" {
		return r.rows("SELECT id,org_id,invited_email,invited_role,"+inviteStatus+",expires_at,created_at,NULL::text token FROM invites WHERE org_id=$1 ORDER BY created_at DESC,id DESC", r.org)
	}
	in := struct{ Email, Role string }{Role: "MEMBER"}
	r.decode(&in)
	email := normalizeEmail(in.Email)
	choice(in.Role, "OWNER", "ADMIN", "MEMBER")
	require(in.Role != "OWNER" || r.role == "OWNER", 403, "Only owners can invite another owner")
	r.one("SELECT id FROM organizations WHERE id=$1 FOR UPDATE", r.org)
	require(!r.exists("SELECT 1 FROM org_members m JOIN users u ON u.id=m.user_id WHERE m.org_id=$1 AND u.email=$2", r.org, email), 409, "User is already a member")
	r.exec("UPDATE invites SET status='EXPIRED' WHERE org_id=$1 AND invited_email=$2 AND status='PENDING' AND expires_at<=now()", r.org, email)
	require(!r.exists("SELECT 1 FROM invites WHERE org_id=$1 AND invited_email=$2 AND status='PENDING'", r.org, email), 409, "Invite already sent")
	token := randomToken()
	expires := time.Now().UTC().Add(r.invite)
	invite := r.one(`INSERT INTO invites(org_id,invited_by_user_id,invited_email,invited_role,token,expires_at,status,created_at)
 VALUES($1,$2,$3,$4,$5,$6,'PENDING',now()) RETURNING id,org_id,invited_email,invited_role,token,expires_at,status,created_at`, r.org, r.user, email, in.Role, token, expires)
	id := invite["id"].(int64)
	r.exec(notifyInvite, id)
	r.mail(email, "Invitation to Workly", "Open your invitation using this address. Keep this link private.\r\n\r\n"+r.settings.Site+"/invite/"+token)
	r.enqueue("ORG_MEMBER_INVITED", "ORG_INVITATION", id, r.org, object{
		"organization_id": r.org, "invited_by_user_id": r.user, "invited_email": email, "invited_role": in.Role,
		"invite_id": id, "invite_token": token, "expires_at": expires})
	return invite
}

func (r *request) myInvites() any {
	return r.rows(`SELECT i.id,org_id,o.name org_name,invited_role,`+inviteStatus+`,expires_at,i.created_at,token,'/invite/'||token accept_url
 FROM invites i JOIN organizations o ON o.id=i.org_id WHERE lower(invited_email)=$1 AND status<>'REVOKED' ORDER BY i.created_at DESC,i.id DESC`, r.email)
}

func (r *request) revoke() any {
	id := r.id("inviteId")
	org := r.one("SELECT org_id FROM invites WHERE id=$1", id)["orgId"]
	require(r.exists("SELECT 1 FROM org_members WHERE org_id=$1 AND user_id=$2 AND role IN ('ADMIN','OWNER')", org, r.user), 403, "Administrator required")
	r.exec("UPDATE invites SET status='REVOKED' WHERE id=$1 AND status='PENDING'", id)
	return nil
}

func (r *request) respond() any {
	invite := r.one("SELECT id,org_id,invited_role,invited_email,status,expires_at>now() valid FROM invites WHERE token=$1 FOR UPDATE", r.PathValue("token"))
	require(strings.EqualFold(invite["invitedEmail"].(string), r.email), 403, "Invite belongs to another user")
	require(invite["status"] == "PENDING", 409, "Invite is not pending")
	require(invite["valid"] == true, 403, "Invite expired")
	state := "DECLINED"
	if strings.HasSuffix(r.URL.Path, "/accept") {
		state = "ACCEPTED"
		r.exec("INSERT INTO org_members(org_id,user_id,role,created_at) VALUES($1,$2,$3,now()) ON CONFLICT DO NOTHING", invite["orgId"], r.user, invite["invitedRole"])
	}
	r.exec("UPDATE invites SET status=$1 WHERE id=$2", state, invite["id"])
	return nil
}

func (r *request) comments() any {
	const query = `SELECT c.id,c.issue_id,c.author_user_id author_id,u.name author_name,c.body,c.created_at
 FROM comments c JOIN users u ON u.id=c.author_user_id WHERE c.issue_id=$1 `
	if r.Method == "POST" {
		var in struct{ Body string }
		r.decode(&in)
		c := r.one("INSERT INTO comments(issue_id,author_user_id,body,created_at) VALUES($1,$2,$3,now()) RETURNING id", r.issue, r.user, field(in.Body, 1, 10000))
		comment := r.one(query+"AND c.id=$2", r.issue, c["id"])
		r.record("ISSUE_COMMENTED", nil)
		r.notifyComment(comment)
		return comment
	}
	if r.PathValue("commentId") == "" {
		return r.rows(query+"ORDER BY c.created_at,c.id", r.issue)
	}
	comment := r.one(query+"AND c.id=$2", r.issue, r.id("commentId"))
	if r.Method == "PUT" {
		require(comment["authorId"] == r.user, 403, "Only the author can edit this comment")
		var in struct{ Body string }
		r.decode(&in)
		r.exec("UPDATE comments SET body=$1 WHERE id=$2", field(in.Body, 1, 10000), comment["id"])
		return r.one(query+"AND c.id=$2", r.issue, comment["id"])
	}
	if r.Method != "DELETE" {
		return comment
	}
	require(comment["authorId"] == r.user, 403, "Only the author can delete this comment")
	r.exec("DELETE FROM notifications WHERE comment_id=$1", comment["id"])
	r.exec("DELETE FROM comments WHERE id=$1", comment["id"])
	return nil
}

func (r *request) notifyComment(c object) {
	r.exec(notifyComment, c["id"])
	r.exec(`INSERT INTO notifications(user_id,type,message,action_event,action_payload,issue_id,comment_id,created_at)
    SELECT u.id,'ISSUE_COMMENTED',left($1::text||' mentioned you on '||i.title,255),'ISSUE_COMMENT',
    jsonb_build_object('issueId',i.id,'projectId',i.project_id,'issueUrl',format('/app/orgs/%s/projects/%s/issues/%s',$2::bigint,i.project_id,i.id)),i.id,$3,now()
    FROM issues i JOIN project_members m ON i.project_id=m.project_id JOIN users u ON u.id=m.user_id
    WHERE i.id=$4 AND u.id<>$5 AND position('@'||lower(u.email)||' ' in regexp_replace(lower($6::text)||' ','[[:space:]]+',' ','g'))>0
    AND NOT EXISTS(SELECT 1 FROM notifications n WHERE n.comment_id=$3 AND n.user_id=u.id)`, c["authorName"], r.org, c["id"], r.issue, r.user, c["body"])
	if r.topic == "" {
		return
	}
	issue := r.one(`SELECT i.title,i.reporter_user_id reporter_id,u.email reporter_email,i.assignee_user_id assignee_id,a.email assignee_email
 FROM issues i JOIN users u ON u.id=i.reporter_user_id LEFT JOIN users a ON a.id=i.assignee_user_id WHERE i.id=$1`, r.issue)
	id := c["id"].(int64)
	payload := object{"comment_id": id, "issue_id": r.issue, "project_id": r.project, "author_id": r.user,
		"author_name": c["authorName"], "author_email": r.email, "body": c["body"], "created_at": c["createdAt"],
		"issue_title": issue["title"], "reporter_id": issue["reporterId"], "reporter_email": issue["reporterEmail"]}
	if issue["assigneeId"] != nil {
		payload["assignee_id"] = issue["assigneeId"]
		payload["assignee_email"] = issue["assigneeEmail"]
	}
	r.enqueue("ISSUE_COMMENTED", "COMMENT", id, r.issue, payload)
}

func (r *request) unread() any {
	return r.one("SELECT count(*) n FROM notifications WHERE user_id=$1 AND read_at IS NULL", r.user)["n"]
}

func (r *request) markRead() any {
	if r.PathValue("id") == "" {
		r.exec("UPDATE notifications SET read_at=now() WHERE user_id=$1 AND read_at IS NULL", r.user)
	} else {
		require(r.exec("UPDATE notifications SET read_at=coalesce(read_at,now()) WHERE user_id=$1 AND id=$2", r.user, r.id("id")) > 0, 404, "Notification not found")
	}
	return nil
}

func (r *request) notifications() any {
	page, size := r.param("page", 0), r.param("size", 5)
	require(page >= 0 && size > 0 && size <= 500, 400, "Invalid pagination")
	const filter = " FROM notifications WHERE user_id=$1 AND (NOT $2::boolean OR read_at IS NULL)"
	unread := r.URL.Query().Get("unreadOnly") == "true"
	total := int(r.one("SELECT count(*) n"+filter, r.user, unread)["n"].(int64))
	pages := (total + size - 1) / size
	data := r.rows(`SELECT id,type,message,action_event,action_payload,created_at,read_at,read_at IS NOT NULL AS read,
 action_payload->>'acceptUrl' action_url,action_payload->'inviteId' invite_id`+filter+" ORDER BY created_at DESC,id DESC LIMIT $3 OFFSET $4", r.user, unread, size, page*size)
	sort := object{"empty": true, "sorted": false, "unsorted": true}
	return object{"content": data, "size": size, "number": page, "totalPages": pages, "totalElements": total,
		"first": page == 0, "last": page+1 >= pages, "numberOfElements": len(data), "empty": len(data) == 0, "sort": sort,
		"pageable": object{"pageNumber": page, "pageSize": size, "offset": page * size, "paged": true, "unpaged": false, "sort": sort}}
}
