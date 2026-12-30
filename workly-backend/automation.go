package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

func (r *request) notice(message, where string, extra ...any) {
	args := append([]any{r.issue, message, r.org}, extra...)
	r.exec(`INSERT INTO notifications(user_id,type,message,action_event,action_payload,issue_id,created_at)
 SELECT m.user_id,'ISSUE_STATUS_CHANGED',left($2::text||' · '||i.title,255),'ISSUE_STATUS_CHANGED',
 jsonb_build_object('issueId',i.id,'projectId',i.project_id,'issueUrl',format('/app/orgs/%s/projects/%s/issues/%s',$3::bigint,i.project_id,i.id)),i.id,now()
 FROM issues i JOIN project_members m ON m.project_id=i.project_id WHERE i.id=$1 AND (`+where+")", args...)
}

func (r *request) events(created bool, before object) {
	row := r.one("SELECT status,priority FROM issues WHERE id=$1", r.issue)
	if created {
		r.trigger("created")
	}
	if row["priority"] == "HIGHEST" && before["priority"] != "HIGHEST" {
		r.trigger("urgent")
	}
	if row["status"] == "DONE" && before["status"] != "DONE" {
		r.trigger("completed")
	}
}

func (r *request) trigger(event string) {
	for _, rule := range r.rows("SELECT id,name,detail FROM planning WHERE project_id=$1 AND category='rule' AND split_part(detail,':',1)=$2", r.project, event) {
		if event == "due" && r.exec("INSERT INTO rule_runs SELECT $1,id,due_date FROM issues WHERE id=$2 ON CONFLICT DO NOTHING", rule["id"], r.issue) == 0 {
			continue
		}
		_, action, _ := strings.Cut(rule["detail"].(string), ":")
		name := rule["name"].(string)
		switch action {
		case "notify reporter":
			r.notice(name, "m.user_id=i.reporter_user_id")
		case "notify assignees":
			r.notice(name, "m.user_id=i.assignee_user_id OR m.user_id IN (SELECT user_id FROM issue_people WHERE issue_id=i.id)")
		case "notify admins":
			r.notice(name, "m.role='ADMIN'")
		case "raise priority":
			r.exec("UPDATE issues SET priority='HIGH',updated_at=now() WHERE id=$1 AND priority NOT IN ('HIGH','HIGHEST')", r.issue)
		case "finish":
			dest := r.rows(`SELECT c.id FROM columns c JOIN boards b ON c.board_id=b.id WHERE b.project_id=$1
       AND coalesce(c.mapped_status,upper(c.name))='DONE' ORDER BY c.order_index LIMIT 1`, r.project)
			if len(dest) == 0 {
				continue
			}
			if r.exec(`UPDATE issues SET status='DONE',column_id=$1,order_index=(SELECT coalesce(max(order_index),0)+1 FROM issues WHERE column_id=$1),updated_at=now() WHERE id=$2 AND status<>'DONE'`, dest[0]["id"], r.issue) > 0 {
				r.trigger("completed")
			}
		}
		r.exec("INSERT INTO audit_events(org_id,project_id,issue_id,action) VALUES($1,$2,$3,$4)", r.org, r.project, r.issue, "Automation · "+name)
	}
	if event != "due" && os.Getenv("WORKLY_WEBHOOK_URL") != "" && os.Getenv("WORKLY_WEBHOOK_PROJECT") == idText(r.project) {
		r.exec(`INSERT INTO delivery_queue(issue_id,event,payload) SELECT id,$2,jsonb_build_object('event',$2::text,'project',project_id,'issue',id,'title',title,'status',status) FROM issues WHERE id=$1`, r.issue, event)
	}
}

// Schedules are owned by the project. A delayed run creates one copy, then
// advances to the next future date. The transaction also claims each reminder.
func (r *request) processSchedules() {
	for _, row := range r.rows(`SELECT id,repeat_every,next_run::text FROM issues WHERE project_id=$1 AND NOT archived AND next_run<=current_date ORDER BY id LIMIT 30 FOR UPDATE`, r.project) {
		id := row["id"].(int64)
		next, err := time.Parse(time.DateOnly, row["nextRun"].(string))
		check(err)
		today := time.Now().UTC().Format(time.DateOnly)
		for next.Format(time.DateOnly) <= today {
			switch row["repeatEvery"] {
			case "day":
				next = next.AddDate(0, 0, 1)
			case "week":
				next = next.AddDate(0, 0, 7)
			case "month":
				end := time.Date(next.Year(), next.Month()+2, 0, 0, 0, 0, 0, time.UTC)
				next = time.Date(end.Year(), end.Month(), min(next.Day(), end.Day()), 0, 0, 0, 0, time.UTC)
			default:
				panic("invalid recurrence")
			}
		}
		copy := r.one(`WITH dest AS (SELECT c.id,c.mapped_status FROM columns c JOIN boards b ON b.id=c.board_id
        WHERE b.project_id=$1 AND coalesce(c.mapped_status,upper(c.name))<>'DONE' ORDER BY c.order_index,c.id LIMIT 1)
      INSERT INTO issues(project_id,column_id,title,description,kind,priority,status,reporter_user_id,assignee_user_id,story_points,due_date,order_index,created_at,updated_at)
      SELECT $1,d.id,i.title,i.description,i.kind,i.priority,coalesce(d.mapped_status,'TO_DO'),i.reporter_user_id,i.assignee_user_id,i.story_points,current_date,
      (SELECT coalesce(max(order_index),0)+1 FROM issues WHERE column_id=d.id),now(),now()
      FROM issues i CROSS JOIN dest d WHERE i.id=$2 RETURNING id,reporter_user_id`, r.project, id)
		r.issue = copy["id"].(int64)
		r.user = copy["reporterUserId"].(int64)
		r.exec("INSERT INTO issue_people SELECT $1,user_id FROM issue_people WHERE issue_id=$2", r.issue, id)
		r.exec("INSERT INTO issue_values SELECT $1,field_id,value FROM issue_values WHERE issue_id=$2", r.issue, id)
		r.exec("INSERT INTO issue_labels(issue_id,label_id) SELECT $1,label_id FROM issue_labels WHERE issue_id=$2", r.issue, id)
		r.exec("UPDATE issues SET next_run=$2 WHERE id=$1", id, next.Format(time.DateOnly))
		r.record("ISSUE_CREATED", "Recurring issue")
		r.notice("Recurring assignment", "m.user_id=i.assignee_user_id OR m.user_id IN (SELECT user_id FROM issue_people WHERE issue_id=i.id)")
		r.events(true, nil)
	}
	for _, row := range r.rows(`SELECT DISTINCT i.id FROM issues i JOIN planning p ON p.project_id=i.project_id
   WHERE i.project_id=$1 AND p.category='rule' AND p.detail LIKE 'due:%' AND NOT i.archived AND i.status<>'DONE'
   AND i.due_date BETWEEN current_date AND current_date+1 AND NOT EXISTS
   (SELECT 1 FROM rule_runs x WHERE x.rule_id=p.id AND x.issue_id=i.id AND x.due=i.due_date) LIMIT 100`, r.project) {
		r.issue = row["id"].(int64)
		r.trigger("due")
	}
	if r.issue != 0 {
		r.exec("UPDATE projects SET revision=revision+1 WHERE id=$1", r.project)
	}
}

func (a *app) runSchedules(parent context.Context) {
	ctx, cancel := context.WithTimeout(parent, 20*time.Second)
	defer cancel()
	ids, err := a.db.Query(ctx, `SELECT DISTINCT project_id FROM issues i WHERE NOT i.archived AND (next_run<=current_date OR
 (i.status<>'DONE' AND i.due_date BETWEEN current_date AND current_date+1 AND EXISTS
 (SELECT 1 FROM planning p WHERE p.project_id=i.project_id AND p.category='rule' AND p.detail LIKE 'due:%' AND NOT EXISTS
 (SELECT 1 FROM rule_runs x WHERE x.rule_id=p.id AND x.issue_id=i.id AND x.due=i.due_date))))`)
	if err != nil {
		return
	}
	projects, err := pgx.CollectRows(ids, pgx.RowTo[int64])
	if err != nil {
		return
	}
	for _, id := range projects {
		func() {
			defer func() {
				if recover() != nil {
					log.Printf("Schedule deferred for project %d", id)
				}
			}()
			err := pgx.BeginFunc(ctx, a.db, func(tx pgx.Tx) error {
				r := request{app: a, tx: tx, project: id, Request: (&http.Request{}).WithContext(ctx)}
				r.org = r.one("SELECT org_id FROM projects WHERE id=$1 FOR UPDATE", id)["orgId"].(int64)
				r.processSchedules()
				return nil
			})
			if err != nil {
				log.Printf("Schedule failed for project %d", id)
			}
		}()
	}
}

func (a *app) jobs(ctx context.Context) {
	tick := time.NewTicker(15 * time.Second)
	defer tick.Stop()
	for {
		a.runSchedules(ctx)
		a.scheduledBackup(ctx)
		if os.Getenv("WORKLY_WEBHOOK_URL") != "" {
			a.dispatch(ctx)
		}
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
	}
}
