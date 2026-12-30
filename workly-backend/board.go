package main

import (
	"encoding/json"
	"regexp"
	"strings"
)

func (r *request) board() any {
	return r.one("SELECT id,project_id,created_at,updated_at FROM boards WHERE project_id=$1", r.project)
}

func (r *request) columns() any {
	board := r.board().(object)["id"]
	const fields = "id,board_id,name,mapped_status,order_index,created_at,updated_at"
	var id int64
	if r.PathValue("columnId") != "" {
		id = r.id("columnId")
	}
	switch r.Method {
	case "DELETE":
		require(!r.exists("SELECT 1 FROM issues WHERE column_id=$1", id), 409, "Move all issues, including archived issues, before deleting this column")
		require(r.exec("DELETE FROM columns WHERE id=$1 AND board_id=$2", id, board) > 0, 404, "Column not found")
		return nil
	case "POST", "PUT":
		var in struct {
			Name         *string
			OrderIndex   *int
			MappedStatus *string
		}
		r.decode(&in)
		optional(in.Name, 1, 100)
		if in.MappedStatus != nil {
			r.admin()
			require(id != 0, 400, "Create the column first")
			if *in.MappedStatus != "" {
				status(*in.MappedStatus)
			}
		}
		if in.Name != nil {
			require(!r.exists("SELECT 1 FROM columns WHERE board_id=$1 AND lower(name)=lower($2) AND id<>$3", board, in.Name, id), 409, "Column name already exists")
		}
		if id == 0 {
			require(in.Name != nil, 400, "Name required")
			return r.one(`INSERT INTO columns(board_id,name,order_index,created_at,updated_at)
   SELECT $1,$2,coalesce(max(order_index)+1,0),now(),now() FROM columns WHERE board_id=$1 RETURNING `+fields, board, in.Name)
		}
		col := r.one("UPDATE columns SET name=coalesce($1,name),order_index=coalesce($2,order_index),mapped_status=nullif(coalesce($5::text,mapped_status),''),updated_at=now() WHERE board_id=$3 AND id=$4 RETURNING "+fields, in.Name, in.OrderIndex, board, id, in.MappedStatus)
		if in.MappedStatus != nil && *in.MappedStatus != "" {
			r.exec("UPDATE issues SET status=$2,updated_at=now() WHERE column_id=$1 AND status<>$2", id, in.MappedStatus)
		}
		return col
	}
	return r.rows("SELECT "+fields+" FROM columns WHERE board_id=$1 ORDER BY order_index,id", board)
}

var hexColor = regexp.MustCompile("^#([a-fA-F0-9]{3}|[a-fA-F0-9]{6}|[a-fA-F0-9]{8})$")

func (r *request) labels() any {
	const fields = "id,project_id,name,color,created_at"
	var id int64
	if r.PathValue("labelId") != "" {
		id = r.id("labelId")
	}
	switch r.Method {
	case "DELETE":
		r.one("SELECT id FROM labels WHERE project_id=$1 AND id=$2", r.project, id)
		r.exec("DELETE FROM issue_labels WHERE label_id=$1", id)
		r.exec("DELETE FROM labels WHERE id=$1", id)
		return nil
	case "POST", "PUT":
		var in struct{ Name, Color *string }
		r.decode(&in)
		optional(in.Name, 1, 50)
		require(in.Color == nil || hexColor.MatchString(*in.Color), 400, "Invalid hex color")
		if in.Name != nil {
			require(!r.exists("SELECT 1 FROM labels WHERE project_id=$1 AND lower(name)=lower($2) AND id<>$3", r.project, in.Name, id), 409, "Label already exists")
		}
		if id == 0 {
			require(in.Name != nil && in.Color != nil, 400, "Name and color required")
			return r.one("INSERT INTO labels(project_id,name,color,created_at) VALUES($1,$2,$3,now()) RETURNING "+fields, r.project, in.Name, in.Color)
		}
		return r.one("UPDATE labels SET name=coalesce($1,name),color=coalesce($2,color) WHERE project_id=$3 AND id=$4 RETURNING "+fields, in.Name, in.Color, r.project, id)
	}
	return r.rows("SELECT "+fields+" FROM labels WHERE project_id=$1 ORDER BY name", r.project)
}

const sprintQuery = `SELECT s.id,s.project_id,s.name,s.goal,s.status,s.start_date::text,s.end_date::text,s.created_at,s.updated_at,
 count(i.id) issue_count,coalesce(sum(i.story_points),0) points_total,
 coalesce(sum(i.story_points) FILTER(WHERE i.status='DONE'),0) points_done
 FROM sprints s LEFT JOIN issues i ON i.sprint_id=s.id AND NOT i.archived WHERE s.project_id=$1 `

func (r *request) sprints() any {
	var id int64
	if r.PathValue("sprintId") != "" {
		id = r.id("sprintId")
	}
	switch r.Method {
	case "DELETE":
		r.one("SELECT id FROM sprints WHERE project_id=$1 AND id=$2", r.project, id)
		r.exec("UPDATE issues SET sprint_id=NULL,updated_at=now() WHERE sprint_id=$1", id)
		r.exec("DELETE FROM sprints WHERE id=$1", id)
		return nil
	case "POST", "PUT":
		var in struct{ Name, Goal, StartDate, EndDate, Status *string }
		r.decode(&in)
		optional(in.Name, 1, 120)
		date(in.StartDate)
		date(in.EndDate)
		if id == 0 {
			require(in.Name != nil, 400, "Name required")
			id = r.one(`INSERT INTO sprints(project_id,name,goal,start_date,end_date,status,created_at,updated_at)
   VALUES($1,$2,$3,$4,$5,'PLANNED',now(),now()) RETURNING id`, r.project, in.Name, in.Goal, in.StartDate, in.EndDate)["id"].(int64)
		} else {
			if in.Status != nil && choice(*in.Status, "PLANNED", "ACTIVE", "COMPLETED") == "ACTIVE" {
				r.exec("UPDATE sprints SET status='COMPLETED',updated_at=now() WHERE project_id=$1 AND status='ACTIVE' AND id<>$2", r.project, id)
			}
			r.exec(`UPDATE sprints SET name=coalesce($1,name),goal=coalesce($2,goal),status=coalesce($3,status),
    start_date=coalesce($4,start_date),end_date=coalesce($5,end_date),updated_at=now() WHERE id=$6 AND project_id=$7`,
				in.Name, in.Goal, in.Status, in.StartDate, in.EndDate, id, r.project)
		}
	}
	if id != 0 {
		return r.one(sprintQuery+"AND s.id=$2 GROUP BY s.id", r.project, id)
	}
	if strings.HasSuffix(r.URL.Path, "/active") {
		items := r.rows(sprintQuery+"AND s.status='ACTIVE' GROUP BY s.id", r.project)
		if len(items) == 0 {
			return json.RawMessage("null")
		}
		return items[0]
	}
	return r.rows(sprintQuery+"GROUP BY s.id ORDER BY s.created_at DESC,s.id DESC", r.project)
}

func (r *request) subtasks() any {
	const fields = "id,issue_id,title,done,order_index,created_at,updated_at"
	var in struct {
		Title *string
		Done  *bool
	}
	switch r.Method {
	case "POST":
		r.decode(&in)
		require(in.Title != nil, 400, "Title required")
		return r.one(`INSERT INTO subtasks(issue_id,title,done,order_index,created_at,updated_at)
   SELECT $1,$2,false,coalesce(max(order_index),0)+1,now(),now() FROM subtasks WHERE issue_id=$1 RETURNING `+fields, r.issue, field(*in.Title, 1, 300))
	case "PUT":
		r.decode(&in)
		return r.one("UPDATE subtasks SET title=coalesce($1,title),done=coalesce($2,done),updated_at=now() WHERE issue_id=$3 AND id=$4 RETURNING "+fields, optional(in.Title, 1, 300), in.Done, r.issue, r.id("subtaskId"))
	case "DELETE":
		require(r.exec("DELETE FROM subtasks WHERE id=$1 AND issue_id=$2", r.id("subtaskId"), r.issue) > 0, 404, "Subtask not found")
		return nil
	}
	return r.rows("SELECT "+fields+" FROM subtasks WHERE issue_id=$1 ORDER BY order_index,id", r.issue)
}
