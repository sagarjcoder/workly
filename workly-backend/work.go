package main

import (
	"encoding/csv"
	"fmt"
	"strconv"
	"strings"
	"unicode/utf8"
)

// Keep small files in the same transaction and backup as the issue. List
// metadata separately so opening a board never downloads file content.
func (r *request) files() any {
	const fields = "id,name,uploader_id,created_at,octet_length(content) size"
	if r.Method == "POST" {
		var in struct {
			Name    string
			Content []byte
		}
		r.decode(&in)
		name := field(in.Name, 1, 160)
		quota := r.one("SELECT quota_mb FROM instance_admin FOR UPDATE")["quotaMb"].(int32)
		if quota > 0 {
			require(r.exists("SELECT 1 FROM issue_files HAVING coalesce(sum(octet_length(content)),0)+$1::bigint <= $2::bigint", len(in.Content), int64(quota)<<20), 409, "Attachment storage limit reached")
		}
		require(!strings.ContainsAny(name, "/\\\x00\r\n") && name != "." && name != "..", 400, "Invalid name")
		require(len(in.Content) > 0 && len(in.Content) <= 3<<20, 400, "Choose a nonempty file up to 3 MiB")
		return r.one("INSERT INTO issue_files(issue_id,uploader_id,name,content) VALUES($1,$2,$3,$4) RETURNING "+fields, r.issue, r.user, name, in.Content)
	}
	if r.PathValue("fileId") == "" {
		return r.rows("SELECT "+fields+" FROM issue_files WHERE issue_id=$1 ORDER BY id", r.issue)
	}
	id := r.id("fileId")
	if r.Method == "DELETE" {
		require(r.exec("DELETE FROM issue_files WHERE id=$1 AND issue_id=$2 AND (uploader_id=$3 OR $4)", id, r.issue, r.user, r.role != "MEMBER") > 0, 403, "Only the uploader or a workspace administrator can remove a file")
		return nil
	}
	return r.one("SELECT name,content FROM issue_files WHERE id=$1 AND issue_id=$2", id, r.issue)
}

func (r *request) hours() any {
	switch r.Method {
	case "POST":
		var in struct {
			Minutes int
			Note    string
		}
		r.decode(&in)
		require(in.Minutes >= 1 && in.Minutes <= 1440, 400, "Enter 1 to 1440 minutes")
		return r.one("INSERT INTO issue_hours(issue_id,author_id,minutes,note) VALUES($1,$2,$3,$4) RETURNING id", r.issue, r.user, in.Minutes, field(in.Note, 0, 500))
	case "DELETE":
		require(r.exec("DELETE FROM issue_hours WHERE id=$1 AND author_id=$2 AND issue_id=$3", r.id("entryId"), r.user, r.issue) > 0, 403, "Only the author can remove time")
		return nil
	}
	return r.rows("SELECT h.id,h.author_id,u.name author,h.minutes,h.note,h.created_at FROM issue_hours h JOIN users u ON u.id=h.author_id WHERE h.issue_id=$1 ORDER BY h.id DESC", r.issue)
}

func csvSafe(s string) string {
	if strings.HasPrefix(s, "'") || strings.HasPrefix(s, "\t") || strings.HasPrefix(s, "\r") || strings.HasPrefix(s, "\n") || strings.ContainsAny(firstChar(strings.TrimSpace(s)), "=+-@") {
		return "'" + s
	}
	return s
}
func firstChar(s string) string {
	if s == "" {
		return ""
	}
	return s[:1]
}

func (r *request) csv() any {
	cols := r.rows("SELECT c.name,c.id FROM columns c JOIN boards b ON b.id=c.board_id WHERE b.project_id=$1 ORDER BY c.order_index,c.id", r.project)
	if r.Method == "GET" {
		var buf strings.Builder
		w := csv.NewWriter(&buf)
		w.Write([]string{"title", "description", "type", "column", "status", "priority", "dueDate", "storyPoints", "minutes"})
		for _, row := range r.rows(`SELECT i.id,i.title,i.description,i.kind,c.name,i.status,i.priority,i.due_date::text due,i.story_points points,
    (SELECT coalesce(sum(minutes),0) FROM issue_hours WHERE issue_id=i.id) minutes
    FROM issues i JOIN columns c ON c.id=i.column_id WHERE i.project_id=$1 AND NOT i.archived ORDER BY c.order_index,i.order_index,i.id`, r.project) {
			var record []string
			for _, k := range []string{"title", "description", "kind", "name", "status", "priority", "due", "points", "minutes"} {
				s := ""
				if row[k] != nil {
					s = fmt.Sprint(row[k])
				}
				record = append(record, csvSafe(s))
			}
			w.Write(record)
		}
		w.Flush()
		check(w.Error())
		return object{"csv": buf.String()}
	}
	r.admin()
	var in struct {
		CSV     string
		Preview bool
	}
	r.decode(&in)
	require(len(cols) > 0 && len(in.CSV) <= 1<<20, 400, "Add a board column and choose a CSV up to 1 MiB")
	reader := csv.NewReader(strings.NewReader(strings.TrimPrefix(in.CSV, "\ufeff")))
	records, err := reader.ReadAll()
	require(err == nil && len(records) > 1 && len(records) <= 501, 400, "Provide a CSV header and 1 to 500 valid rows")
	keys := map[string]int{}
	for i, h := range records[0] {
		keys[strings.ToLower(strings.TrimSpace(h))] = i
	}
	_, ok := keys["title"]
	require(ok, 400, "A title column is required")
	var batch []issueInput
	for n, row := range records[1:] {
		val := func(k, def string) string {
			i, ok := keys[k]
			if !ok || row[i] == "" {
				return def
			}
			return strings.TrimPrefix(row[i], "'")
		}
		title, desc := strings.TrimSpace(val("title", "")), val("description", "")
		label := fmt.Sprintf("Row %d", n+2)
		require(utf8.RuneCountInString(title) >= 2 && utf8.RuneCountInString(title) <= 200, 400, label+" needs a title with 2 to 200 characters")
		name := val("column", cols[0]["name"].(string))
		var col int64
		for _, c := range cols {
			if strings.EqualFold(name, c["name"].(string)) {
				col = c["id"].(int64)
				break
			}
		}
		require(col > 0, 400, label+" has an unknown column")
		kind := choice(val("type", "Task"), "Task", "Bug", "Story", "Epic", "Improvement")
		priority := choice(strings.ToUpper(val("priority", "MEDIUM")), "LOWEST", "LOW", "MEDIUM", "HIGH", "HIGHEST")
		state := strings.ToUpper(strings.ReplaceAll(name, " ", "_"))
		if state != "DONE" && state != "IN_PROGRESS" && state != "IN_REVIEW" {
			state = "TO_DO"
		}
		state = status(val("status", state))
		input := issueInput{Title: &title, Description: &desc, Kind: &kind, ColumnID: &col, Priority: &priority, Status: &state}
		if day := val("duedate", ""); day != "" {
			date(&day)
			input.DueDate = &day
		}
		if raw := val("storypoints", ""); raw != "" {
			pts, err := strconv.ParseInt(raw, 10, 32)
			require(err == nil && pts >= 0, 400, label+" has invalid points")
			points := int32(pts)
			input.StoryPoints = &points
		}
		batch = append(batch, input)
	}
	if !in.Preview {
		for _, item := range batch {
			r.issue = 0
			r.writeIssue(item)
		}
	}
	return object{"count": len(batch), "firstTitle": *batch[0].Title}
}
