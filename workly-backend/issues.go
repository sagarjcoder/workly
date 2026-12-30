package main

import (
	"slices"
)

const issueQuery = `SELECT i.id,i.project_id,i.column_id,i.title,i.description,i.kind,i.parent_id,i.blocker_id,i.archived,i.priority,i.status,
 i.reporter_user_id reporter_id,i.assignee_user_id assignee_id,i.story_points,i.due_date::text,i.sprint_id,
 i.order_index,i.created_at,i.updated_at,i.start_on::text,i.milestone_id,i.repeat_every,i.next_run::text,
 coalesce((SELECT jsonb_agg(user_id ORDER BY user_id) FROM issue_people WHERE issue_id=i.id AND user_id IS DISTINCT FROM i.assignee_user_id),'[]') collaborator_ids,
 coalesce((SELECT jsonb_object_agg(field_id,value) FROM issue_values WHERE issue_id=i.id),'{}') custom_values,
 coalesce((SELECT jsonb_agg(jsonb_build_object('id',l.id,'projectId',l.project_id,'name',l.name,'color',l.color,'createdAt',l.created_at) ORDER BY l.name)
  FROM labels l JOIN issue_labels il ON il.label_id=l.id WHERE il.issue_id=i.id),'[]') labels
 FROM issues i WHERE i.project_id=$1 `

func (r *request) column(id int64) string {
	return r.one("SELECT c.name FROM columns c JOIN boards b ON b.id=c.board_id WHERE c.id=$1 AND b.project_id=$2", id, r.project)["name"].(string)
}

func status(s string) string { return choice(s, "TO_DO", "IN_PROGRESS", "IN_REVIEW", "DONE") }

func (r *request) issues() any {
	if r.Method == "POST" || r.Method == "PUT" {
		r.saveIssue()
	}
	if r.issue != 0 {
		return r.one(issueQuery+"AND i.id=$2", r.project, r.issue)
	}
	if r.cache != nil && r.URL.RawQuery == "" && r.Method == "GET" {
		return r.cachedBoard()
	}
	query := r.URL.Query()
	var columnID, filter any
	if raw := query.Get("columnId"); raw != "" {
		id := parseID(raw)
		r.column(id)
		columnID = id
	}
	if raw := query.Get("status"); raw != "" {
		filter = status(raw)
	}
	order := "i.created_at DESC,i.id DESC"
	if columnID != nil {
		order = "i.order_index,i.id"
	}
	return r.rows(issueQuery+`AND i.archived=$2 AND ($3::bigint IS NULL OR i.column_id=$3) AND ($4::text IS NULL OR i.status=$4) ORDER BY `+order,
		r.project, query.Get("archived") == "true", columnID, filter)
}

type issueInput struct {
	StartOn, RepeatEvery, NextRun                              *string
	MilestoneID                                                *int64
	CollaboratorIDs                                            []int64
	CustomValues                                               map[string]string
	Kind                                                       *string
	ParentID, BlockerID                                        *int64
	Archived                                                   *bool
	Title, Description, Priority, Status, DueDate              *string
	ColumnID, AssigneeID, SprintID                             *int64
	StoryPoints                                                *int32
	ClearStoryPoints, ClearDueDate, ClearSprint, ClearAssignee bool
	LabelIDs                                                   []int64
}

func (r *request) saveIssue() {
	var in issueInput
	r.decode(&in)
	r.writeIssue(in)
}

func (r *request) writeIssue(in issueInput) {
	optional(in.Title, 2, 200)
	if in.Status != nil {
		status(*in.Status)
	}
	if in.Priority != nil {
		choice(*in.Priority, "HIGHEST", "HIGH", "MEDIUM", "LOW", "LOWEST")
	}
	require(in.StoryPoints == nil || *in.StoryPoints >= 0, 400, "Story points must be nonnegative")
	date(in.DueDate)
	if in.ColumnID != nil {
		r.column(*in.ColumnID)
		if mapped, ok := r.one("SELECT mapped_status FROM columns WHERE id=$1", in.ColumnID)["mappedStatus"].(string); ok {
			in.Status = &mapped
		}
	} else if in.Status != nil && r.issue != 0 {
		require(!r.exists("SELECT 1 FROM columns c JOIN issues i ON c.id=i.column_id WHERE i.id=$1 AND c.mapped_status<>$2", r.issue, in.Status), 400, "Move to a column with this status")
	}
	if in.SprintID != nil {
		r.one("SELECT id FROM sprints WHERE project_id=$1 AND id=$2", r.project, in.SprintID)
	}
	var assignee string
	if in.AssigneeID != nil {
		assignee = r.one("SELECT u.name FROM project_members m JOIN users u ON u.id=m.user_id WHERE m.project_id=$1 AND m.user_id=$2", r.project, in.AssigneeID)["name"].(string)
	}
	created := r.issue == 0
	before := object{}
	if !created {
		before = r.one("SELECT status,priority FROM issues WHERE id=$1", r.issue)
	}
	notify := created
	if r.issue == 0 {
		require(in.Title != nil && in.ColumnID != nil, 400, "Title and columnId required")
		row := r.one(`INSERT INTO issues(project_id,column_id,title,description,priority,status,reporter_user_id,assignee_user_id,
   story_points,due_date,sprint_id,order_index,created_at,updated_at)
   VALUES($1,$2,$3,$4,coalesce($5,'MEDIUM'),coalesce($6,'TO_DO'),$7,$8,$9,$10,$11,
    (SELECT coalesce(max(order_index),0)+1 FROM issues WHERE column_id=$2),now(),now()) RETURNING id`,
			r.project, in.ColumnID, in.Title, in.Description, in.Priority, in.Status, r.user, in.AssigneeID, in.StoryPoints, in.DueDate, in.SprintID)
		r.issue = row["id"].(int64)
		r.record("ISSUE_CREATED", nil)
	} else {
		prev := r.one("SELECT assignee_user_id FROM issues WHERE id=$1", r.issue)
		r.exec(`UPDATE issues SET title=coalesce($1,title),description=coalesce($2,description),priority=coalesce($3,priority),
   status=coalesce($4,status),column_id=coalesce($5,column_id),
   assignee_user_id=CASE WHEN $6 THEN NULL ELSE coalesce($7,assignee_user_id) END,
   story_points=CASE WHEN $8 THEN NULL ELSE coalesce($9,story_points) END,
   due_date=CASE WHEN $10 THEN NULL ELSE coalesce($11,due_date) END,
   sprint_id=CASE WHEN $12 THEN NULL ELSE coalesce($13,sprint_id) END,updated_at=now() WHERE id=$14`,
			in.Title, in.Description, in.Priority, in.Status, in.ColumnID, in.ClearAssignee, in.AssigneeID, in.ClearStoryPoints, in.StoryPoints,
			in.ClearDueDate, in.DueDate, in.ClearSprint, in.SprintID, r.issue)
		if !in.ClearAssignee && in.AssigneeID != nil && prev["assigneeUserId"] != *in.AssigneeID {
			notify = true
			r.record("ISSUE_ASSIGNED", "to "+assignee)
		}
	}
	if in.AssigneeID != nil && !in.ClearAssignee && *in.AssigneeID != r.user && notify {
		r.exec(`INSERT INTO notifications(user_id,type,message,action_event,action_payload,issue_id,created_at)
        SELECT $1,'ISSUE_ASSIGNED',left('Assigned to you: '||i.title,255),'ISSUE_ASSIGNED',
        jsonb_build_object('issueId',i.id,'projectId',i.project_id,'issueUrl',format('/app/orgs/%s/projects/%s/issues/%s',$2::bigint,i.project_id,i.id)),i.id,now()
        FROM issues i WHERE i.id=$3`, *in.AssigneeID, r.org, r.issue)
	}
	if in.Kind != nil || in.ParentID != nil || in.BlockerID != nil || in.Archived != nil {
		if in.Kind != nil {
			choice(*in.Kind, "Task", "Bug", "Story", "Epic", "Improvement")
		}
		for _, target := range []*int64{in.ParentID, in.BlockerID} {
			if target == nil || *target == 0 {
				continue
			}
			require(r.exists("SELECT 1 FROM issues WHERE project_id=$1 AND id=$2", r.project, *target), 400, "Choose an issue in this project")
			require(!r.exists(`WITH RECURSIVE chain(id) AS (SELECT $1::bigint UNION
            SELECT unnest(ARRAY[i.parent_id,i.blocker_id]) FROM issues i JOIN chain c ON c.id=i.id)
            SELECT 1 FROM chain WHERE id=$2`, *target, r.issue), 409, "This link creates a cycle")
		}
		r.exec(`UPDATE issues SET kind=coalesce($2,kind),archived=coalesce($3,archived),
          parent_id=nullif(coalesce($4,parent_id),0),blocker_id=nullif(coalesce($5,blocker_id),0) WHERE id=$1`,
			r.issue, in.Kind, in.Archived, in.ParentID, in.BlockerID)
	}
	if in.LabelIDs != nil {
		r.exec("DELETE FROM issue_labels WHERE issue_id=$1", r.issue)
		slices.Sort(in.LabelIDs)
		ids := slices.Compact(in.LabelIDs)
		n := r.exec("INSERT INTO issue_labels(issue_id,label_id) SELECT $1,id FROM labels WHERE project_id=$2 AND id=ANY($3::bigint[])", r.issue, r.project, ids)
		require(n == int64(len(ids)), 404, "Label not found in project")
	}
	r.scheduleIssue(in)
	r.events(created, before)
}

func (r *request) move() any {
	var in struct {
		ColumnID                    int64
		Status                      *string
		BeforeIssueID, AfterIssueID *int64
	}
	r.decode(&in)
	require(in.ColumnID > 0, 400, "columnId required")
	target := r.column(in.ColumnID)
	old := r.one("SELECT column_id,status,priority FROM issues WHERE id=$1", r.issue)
	next := old["status"].(string)
	if in.Status != nil {
		next = status(*in.Status)
	}
	if mapped, ok := r.one("SELECT mapped_status FROM columns WHERE id=$1", in.ColumnID)["mappedStatus"].(string); ok {
		next = mapped
	}
	// Renumber only the destination column so adjacent ranks never collide.
	rows := r.rows("SELECT id FROM issues WHERE column_id=$1 AND id<>$2 ORDER BY order_index,id", in.ColumnID, r.issue)
	ids := make([]int64, len(rows))
	for i, row := range rows {
		ids[i] = row["id"].(int64)
	}
	pos := len(ids)
	if in.BeforeIssueID != nil {
		pos = slices.Index(ids, *in.BeforeIssueID) + 1
		require(pos > 0, 404, "beforeIssueId not in target column")
	}
	if in.AfterIssueID != nil {
		right := slices.Index(ids, *in.AfterIssueID)
		require(right >= 0, 404, "afterIssueId not in target column")
		require(in.BeforeIssueID == nil || pos <= right, 409, "Invalid neighbor order")
		pos = right
	}
	ids = slices.Insert(ids, pos, r.issue)
	r.exec(`UPDATE issues i SET order_index=t.rank FROM unnest($1::bigint[]) WITH ORDINALITY AS t(id,rank)
 WHERE i.id=t.id AND i.order_index<>t.rank`, ids)
	r.exec("UPDATE issues SET column_id=$1,status=$2,updated_at=now() WHERE id=$3", in.ColumnID, next, r.issue)
	if from := old["columnId"].(int64); from != in.ColumnID {
		kind := "ISSUE_MOVED"
		if next == "DONE" && old["status"] != "DONE" {
			kind = "ISSUE_COMPLETED"
		}
		if next != "DONE" && old["status"] == "DONE" {
			kind = "ISSUE_REOPENED"
		}
		r.record(kind, r.column(from)+" → "+target)
	}
	r.events(false, old)
	return r.one(issueQuery+"AND i.id=$2", r.project, r.issue)
}

func (r *request) record(kind string, meta any) {
	r.exec(`INSERT INTO activities(project_id,actor_user_id,type,issue_id,target_title,meta,created_at)
  SELECT project_id,$1,$2,id,title,left($3,300),now() FROM issues WHERE id=$4`, r.user, kind, meta, r.issue)
}

func (r *request) activity() any {
	return r.rows(`SELECT a.id,a.project_id,a.type,a.actor_user_id actor_id,u.name actor_name,a.issue_id,a.target_title,a.meta,a.created_at
 FROM activities a JOIN users u ON u.id=a.actor_user_id WHERE a.project_id=$1 ORDER BY a.created_at DESC,a.id DESC LIMIT $2`, r.project, min(max(r.param("limit", 20), 1), 100))
}
