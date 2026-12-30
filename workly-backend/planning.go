package main

import (
	"encoding/json"
	"fmt"
	"math"
	"strconv"
	"strings"
	"time"
)

func (r *request) planning() any {
	const fields = "id,category,name,detail,target::text,owner_id"
	if r.Method == "GET" {
		return r.rows("SELECT "+fields+" FROM planning WHERE project_id=$1 AND (owner_id IS NULL OR owner_id=$2) ORDER BY id", r.project, r.user)
	}
	if r.Method == "DELETE" {
		id := r.id("itemId")
		item := r.one("SELECT owner_id FROM planning WHERE project_id=$1 AND id=$2", r.project, id)
		if item["ownerId"] == nil {
			r.admin()
		} else {
			require(item["ownerId"] == r.user, 403, "Private view")
		}
		r.exec("DELETE FROM planning WHERE id=$1", id)
		return object{"ok": true}
	}
	var in struct {
		Category, Name, Detail string
		Target                 *string
	}
	r.decode(&in)
	var owner any
	if in.Category == "view" || in.Category == "dashboard" {
		owner = r.user
	} else {
		r.admin()
	}
	require(!r.exists("SELECT 1 FROM planning WHERE project_id=$1 AND owner_id IS NOT DISTINCT FROM $2::bigint GROUP BY project_id HAVING count(*)>=150", r.project, owner), 409, "Remove an unused setting first")
	if in.Category != "milestone" && in.Category != "release" {
		in.Target = nil
	}
	name := field(in.Name, 1, 90)
	detail := field(in.Detail, 0, 10000)
	switch in.Category {
	case "view", "dashboard":
		field(detail, 1, 2000)
	case "field":
		choice(detail, "Text", "Number", "Date", "Checkbox")
	case "milestone", "release":
		require(in.Target != nil, 400, "Choose a date")
		date(in.Target)
	case "template":
		var t struct{ Title, Description, Priority, Kind string }
		require(json.Unmarshal([]byte(detail), &t) == nil, 400, "Invalid template")
		field(t.Title, 2, 200)
		choice(t.Kind, "Task", "Bug", "Story", "Epic", "Improvement")
		choice(t.Priority, "LOWEST", "LOW", "MEDIUM", "HIGH", "HIGHEST")
	case "rule":
		trigger, action, _ := strings.Cut(detail, ":")
		choice(trigger, "created", "completed", "urgent", "due", "merged")
		if action == "finish" {
			require(trigger == "merged", 400, "Only merged changes can close issues")
		} else {
			choice(action, "notify reporter", "notify assignees", "notify admins", "raise priority")
		}
	default:
		require(false, 400, "Invalid planning item")
	}
	return r.one("INSERT INTO planning(project_id,category,name,detail,target,owner_id) VALUES($1,$2,$3,$4,$5,$6) RETURNING "+fields, r.project, in.Category, name, detail, in.Target, owner)
}

func (r *request) scheduleIssue(in issueInput) {
	if in.StartOn != nil {
		if *in.StartOn != "" {
			date(in.StartOn)
		}
		r.exec("UPDATE issues SET start_on=nullif($2::text,'')::date WHERE id=$1", r.issue, in.StartOn)
	}
	if in.StartOn != nil || in.DueDate != nil {
		require(!r.exists("SELECT 1 FROM issues WHERE id=$1 AND start_on>due_date", r.issue), 400, "Start must be on or before the due date")
	}
	if in.MilestoneID != nil {
		id := *in.MilestoneID
		require(id == 0 || r.exists("SELECT 1 FROM planning WHERE project_id=$1 AND id=$2 AND category IN ('milestone','release')", r.project, id), 400, "Invalid milestone")
		r.exec("UPDATE issues SET milestone_id=nullif($2::bigint,0) WHERE id=$1", r.issue, id)
	}
	if in.RepeatEvery != nil {
		cadence := choice(*in.RepeatEvery, "", "day", "week", "month")
		if cadence == "" {
			in.NextRun = nil
		} else {
			require(in.NextRun != nil, 400, "Choose the first repeat date")
			date(in.NextRun)
			require(*in.NextRun >= time.Now().UTC().Format(time.DateOnly), 400, "Choose today or later")
		}
		r.exec("UPDATE issues SET repeat_every=$2,next_run=$3 WHERE id=$1", r.issue, cadence, in.NextRun)
	}
	if in.CollaboratorIDs != nil {
		require(len(in.CollaboratorIDs) <= 100, 400, "Too many assignees")
		r.exec("DELETE FROM issue_people WHERE issue_id=$1 AND NOT (user_id=ANY($2::bigint[]))", r.issue, in.CollaboratorIDs)
		for _, id := range in.CollaboratorIDs {
			require(r.exists("SELECT 1 FROM project_members WHERE project_id=$1 AND user_id=$2", r.project, id), 400, "Choose a project member")
			if r.exec("INSERT INTO issue_people VALUES($1,$2) ON CONFLICT DO NOTHING", r.issue, id) > 0 && id != r.user {
				r.notice("Assigned to you", "m.user_id=$4", id)
			}
		}
	}
	r.exec("DELETE FROM issue_people WHERE issue_id=$1 AND user_id=(SELECT assignee_user_id FROM issues WHERE id=$1)", r.issue)
	for key, value := range in.CustomValues {
		id := parseID(key)
		t := r.one("SELECT detail FROM planning WHERE project_id=$1 AND category='field' AND id=$2", r.project, id)["detail"]
		value = field(value, 0, 500)
		if value == "" {
			r.exec("DELETE FROM issue_values WHERE issue_id=$1 AND field_id=$2", r.issue, id)
			continue
		}
		switch t {
		case "Date":
			date(&value)
		case "Number":
			v, err := strconv.ParseFloat(value, 64)
			require(err == nil && !math.IsNaN(v) && !math.IsInf(v, 0), 400, "Enter a valid number")
		case "Checkbox":
			choice(value, "true", "false")
		}
		r.exec("INSERT INTO issue_values VALUES($1,$2,$3) ON CONFLICT(issue_id,field_id) DO UPDATE SET value=excluded.value", r.issue, id, value)
	}
}

func (r *request) seed(template string) {
	samples := map[string][]string{
		"launch":     {"Define release goals", "Draft launch announcement", "Review launch checklist", "Publish the release"},
		"operations": {"Review open requests", "Check inventory", "Prepare weekly report"},
		"onboarding": {"Send welcome note", "Prepare equipment", "Schedule first check-in"},
		"demo":       {"Collect customer feedback", "Prepare product tour", "Review pricing page", "Publish team handbook", "Check launch metrics", "Send release notes"},
	}
	titles, ok := samples[template]
	require(ok, 400, "Unknown project template")
	cols := r.rows("SELECT c.id FROM columns c JOIN boards b ON c.board_id=b.id WHERE b.project_id=$1 ORDER BY c.order_index", r.project)
	states := []string{"TO_DO", "IN_PROGRESS", "IN_REVIEW", "DONE"}
	var milestone *int64
	now := time.Now().UTC()
	if template == "demo" {
		target := time.Date(now.Year(), now.Month(), 25, 0, 0, 0, 0, time.UTC)
		id := r.one("INSERT INTO planning(project_id,category,name,target) VALUES($1,'milestone','Launch review',$2) RETURNING id", r.project, target)["id"].(int64)
		milestone = &id
	}
	for n, title := range titles {
		pos := 0
		if template == "demo" {
			pos = []int{3, 3, 2, 1, 1, 0}[n]
		}
		day := now.AddDate(0, 0, n+1).Format(time.DateOnly)
		var start *string
		if template == "demo" {
			date := time.Date(now.Year(), now.Month(), 2+4*n, 0, 0, 0, 0, time.UTC)
			value := date.Format(time.DateOnly)
			start = &value
			day = date.AddDate(0, 0, []int{5, 6, 4, 7, 5, 3}[n]).Format(time.DateOnly)
		}
		col := cols[pos]["id"].(int64)
		points := int32(n + 1)
		priority := []string{"HIGH", "MEDIUM", "LOW"}[n%3]
		desc := fmt.Sprintf("Step %d · %s", n+1, title)
		r.issue = 0
		r.writeIssue(issueInput{Title: &title, StartOn: start, MilestoneID: milestone, Description: &desc, DueDate: &day, ColumnID: &col, Status: &states[pos], AssigneeID: &r.user, StoryPoints: &points, Priority: &priority})
	}
	r.issue = 0
}
