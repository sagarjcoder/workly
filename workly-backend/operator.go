package main

import (
	"bytes"
	"context"
	"crypto/subtle"
	"crypto/tls"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"image/png"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"time"

	"github.com/go-ldap/ldap/v3"
	"github.com/jackc/pgx/v5"
)

func directoryLogin(email, password string) bool {
	u, err := url.Parse(os.Getenv("WORKLY_LDAPS_URL"))
	domain := os.Getenv("WORKLY_LDAPS_DOMAIN")
	if err != nil || u.Scheme != "ldaps" || u.Hostname() == "" || domain == "" || !strings.HasSuffix(email, "@"+strings.ToLower(domain)) || password == "" || strings.Count(email, "@") != 1 {
		return false
	}
	conn, err := ldap.DialURL(u.String(), ldap.DialWithDialer(&net.Dialer{Timeout: 4 * time.Second}), ldap.DialWithTLSConfig(&tls.Config{ServerName: u.Hostname(), MinVersion: tls.VersionTLS12}))
	if err != nil {
		return false
	}
	defer conn.Close()
	conn.SetTimeout(4 * time.Second)
	name := email
	if pattern := os.Getenv("WORKLY_LDAPS_BIND"); pattern != "" {
		if !strings.Contains(pattern, "{email}") {
			return false
		}
		name = strings.ReplaceAll(pattern, "{email}", ldap.EscapeDN(email))
	}
	return conn.Bind(name, password) == nil
}

func memoryUsage() int64 {
	b, err := os.ReadFile("/sys/fs/cgroup/memory.current")
	if err != nil {
		return 0
	}
	n, _ := strconv.ParseInt(strings.TrimSpace(string(b)), 10, 64)
	return n
}

func (a *app) brand(w http.ResponseWriter, q *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	var name, logo string
	if a.db.QueryRow(q.Context(), "SELECT brand,logo FROM instance_admin").Scan(&name, &logo) != nil {
		http.Error(w, "Unavailable", 503)
		return
	}
	json.NewEncoder(w).Encode(object{"brand": name, "logo": logo, "directory": os.Getenv("WORKLY_LDAPS_URL") != "" && os.Getenv("WORKLY_LDAPS_DOMAIN") != ""})
}

// Server controls use the operator key, independent of workspace membership.
func (a *app) control(w http.ResponseWriter, q *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	key, err := os.ReadFile(stateFile("setup-key"))
	if err != nil || len(strings.TrimSpace(string(key))) < 32 || subtle.ConstantTimeCompare([]byte(strings.TrimSpace(string(key))), []byte(q.Header.Get("X-Workly-Key"))) != 1 {
		http.Error(w, "Check the operator key.", 403)
		return
	}
	var in struct {
		Action, Brand, Logo            string
		QuotaMB, BackupHour, Retention int
		ID                             int64
	}
	if json.NewDecoder(http.MaxBytesReader(w, q.Body, 200000)).Decode(&in) != nil {
		http.Error(w, "Invalid request", 400)
		return
	}
	ctx := q.Context()
	if in.Action == "download" {
		var name string
		if a.db.QueryRow(ctx, "SELECT filename FROM snapshots WHERE id=$1 AND state='Ready'", in.ID).Scan(&name) != nil || filepath.Base(name) != name || !strings.HasSuffix(name, ".dump") {
			http.NotFound(w, q)
			return
		}
		f, err := os.Open(filepath.Join("/snapshots", name))
		if err != nil {
			http.NotFound(w, q)
			return
		}
		defer f.Close()
		_ = http.NewResponseController(w).SetWriteDeadline(time.Now().Add(30 * time.Minute))
		w.Header().Set("Content-Type", "application/octet-stream")
		w.Header().Set("Content-Disposition", "attachment; filename=workly.dump")
		io.Copy(w, f)
		return
	}
	if in.Action == "backup" {
		if !a.startBackup(ctx, false) {
			http.Error(w, "Backup unavailable or already running. Bundled PostgreSQL is required.", 409)
			return
		}
	}
	if in.Action == "updates" {
		// Explicit opt-in. Never send server identifiers, keys or project data.
		client := http.Client{Timeout: 6 * time.Second}
		resp, e := client.Get("https://api.github.com/repos/sagarjcoder/workly/releases/latest")
		if e != nil {
			http.Error(w, "Release check unavailable", 502)
			return
		}
		defer resp.Body.Close()
		var result struct {
			Tag string `json:"tag_name"`
		}
		if resp.StatusCode == 404 {
			http.Error(w, "No published release found", 404)
			return
		}
		if resp.StatusCode != 200 || json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&result) != nil {
			http.Error(w, "Release check unavailable", 502)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(object{"tag": result.Tag})
		return
	}
	defer func() {
		if v := recover(); v != nil {
			if e, ok := v.(failure); ok {
				http.Error(w, e.message, e.status)
			} else {
				http.Error(w, "Operation failed", 500)
			}
		}
	}()
	var output object
	err = pgx.BeginFunc(ctx, a.db, func(tx pgx.Tx) error {
		r := request{app: a, tx: tx, Request: q}
		if in.Action == "save" {
			require(in.QuotaMB >= 0 && in.QuotaMB <= 1048576 && in.BackupHour >= -1 && in.BackupHour <= 23 && in.Retention >= 1 && in.Retention <= 90, 400, "Check quota, hour and retention")
			require(in.BackupHour < 0 || a.activeStorage() == "bundled", 400, "Schedule external backups with the database provider")
			if in.Logo != "" {
				b, err := base64.StdEncoding.DecodeString(in.Logo)
				require(err == nil && len(b) <= 128<<10, 400, "Choose a PNG up to 128 KiB")
				conf, err := png.DecodeConfig(bytes.NewReader(b))
				require(err == nil && conf.Width <= 512 && conf.Height <= 512, 400, "Use a PNG up to 512 × 512 pixels")
				_, err = png.Decode(bytes.NewReader(b))
				require(err == nil, 400, "Invalid PNG")
			}
			r.exec("UPDATE instance_admin SET brand=$1,logo=$2,quota_mb=$3,backup_hour=$4,retention=$5", field(in.Brand, 1, 60), in.Logo, in.QuotaMB, in.BackupHour, in.Retention)
			r.exec("INSERT INTO audit_events(action) VALUES('Operator updated server preferences')")
		}
		var mem runtime.MemStats
		runtime.ReadMemStats(&mem)
		output = r.one(`SELECT brand,logo,quota_mb,backup_hour,retention,pg_database_size(current_database()) database_bytes,
   (SELECT count(*) FROM users) users,(SELECT count(DISTINCT user_id) FROM refresh_tokens WHERE revoked_at IS NULL AND expires_at>now()) signed_in,
   (SELECT count(*) FROM projects) projects,(SELECT count(*) FROM issues WHERE NOT archived) issues,
   (SELECT coalesce(sum(octet_length(content)),0) FROM issue_files) attachment_bytes,
   (SELECT count(*) FROM mail_jobs) pending_mail,(SELECT count(*) FROM delivery_queue WHERE attempts>=5) failed_hooks FROM instance_admin`)
		output["heap"] = mem.Alloc
		output["memory"] = memoryUsage()
		output["pool"] = a.db.Stat().AcquiredConns()
		output["database"] = a.activeStorage()
		output["version"] = env("WORKLY_VERSION", "0.3.0-dev")
		output["smtp"] = a.settings.Mail.Host != ""
		output["kafka"] = a.settings.Kafka.Servers != "" || os.Getenv("KAFKA_BOOTSTRAP_SERVERS") != ""
		output["redis"] = a.cache != nil
		output["git"] = os.Getenv("WORKLY_GIT_PROVIDER")
		output["webhook"] = os.Getenv("WORKLY_WEBHOOK_URL") != ""
		output["directory"] = os.Getenv("WORKLY_LDAPS_URL") != ""
		output["history"] = r.rows("SELECT id,started,size,state FROM snapshots ORDER BY id DESC LIMIT 100")
		output["log"] = r.rows("SELECT id,at,actor_id,org_id,project_id,issue_id,action FROM audit_events ORDER BY id DESC LIMIT 100")
		return nil
	})
	if err != nil {
		http.Error(w, "Cannot read server status", 503)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(output)
}

// Use the settings of the running connection, even during a settings update.
func (a *app) activeStorage() string {
	if a.settings.Database != "" || os.Getenv("DATABASE_URL") != "" || os.Getenv("DB_URL") != "" || os.Getenv("BUNDLED_DB_PASSWORD_FILE") == "" {
		return "external"
	}
	return "bundled"
}

func (a *app) scheduledBackup(ctx context.Context) {
	if a.activeStorage() != "bundled" {
		return
	}
	var hour int
	if a.db.QueryRow(ctx, "SELECT backup_hour FROM instance_admin").Scan(&hour) == nil && hour == time.Now().UTC().Hour() {
		a.startBackup(ctx, true)
	}
}

func (a *app) startBackup(ctx context.Context, scheduled bool) bool {
	if a.activeStorage() != "bundled" {
		return false
	}
	name := "workly-" + randomToken()[:24] + ".dump"
	var id int64
	err := pgx.BeginFunc(ctx, a.db, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, "SELECT pg_advisory_xact_lock(873240122)"); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, "UPDATE snapshots SET state='Interrupted' WHERE state='Running' AND started<now()-interval '2 hours'")
		if err != nil {
			return err
		}
		return tx.QueryRow(ctx, `INSERT INTO snapshots(filename,state) SELECT $1,'Running' WHERE NOT EXISTS
     (SELECT 1 FROM snapshots WHERE state='Running' OR ($2::boolean AND started>=date_trunc('hour',now()))) RETURNING id`, name, scheduled).Scan(&id)
	})
	if err != nil {
		return false
	}
	go a.dump(id, name)
	return true
}

func (a *app) dump(id int64, name string) {
	ctx, cancel := context.WithTimeout(context.Background(), time.Hour)
	defer cancel()
	cfg := a.db.Config().ConnConfig
	path := filepath.Join("/snapshots", name)
	state := "Failed"
	var size int64
	f, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err == nil {
		cmd := exec.CommandContext(ctx, "pg_dump", "--no-password", "--format=custom", "--exclude-table-data=snapshots", "--exclude-table-data=refresh_tokens", "--exclude-table-data=email_codes", "--exclude-table-data=mail_jobs")
		cmd.Env = []string{"PGHOST=" + cfg.Host, fmt.Sprintf("PGPORT=%d", cfg.Port), "PGDATABASE=" + cfg.Database, "PGUSER=" + cfg.User, "PGPASSWORD=" + cfg.Password, "PGSSLMODE=disable"}
		cmd.Stdout = f
		err = cmd.Run()
		if e := f.Close(); err == nil {
			err = e
		}
		if err == nil {
			err = exec.CommandContext(ctx, "pg_restore", "--list", path).Run()
		}
		if err == nil {
			if stat, e := os.Stat(path); e == nil && stat.Size() > 0 {
				state = "Ready"
				size = stat.Size()
			}
		}
		if state != "Ready" {
			os.Remove(path)
		}
	}
	finish, stop := context.WithTimeout(context.Background(), time.Minute)
	defer stop()
	if _, err = a.db.Exec(finish, "UPDATE snapshots SET state=$1,size=$2 WHERE id=$3", state, size, id); err != nil || state != "Ready" {
		return
	}
	rows, err := a.db.Query(finish, `SELECT filename FROM snapshots WHERE state='Ready' ORDER BY id DESC OFFSET (SELECT retention FROM instance_admin)`)
	if err != nil {
		return
	}
	old, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return
	}
	for _, file := range old {
		if filepath.Base(file) == file && strings.HasPrefix(file, "workly-") && strings.HasSuffix(file, ".dump") {
			if err := os.Remove(filepath.Join("/snapshots", file)); err == nil || os.IsNotExist(err) {
				a.db.Exec(finish, "UPDATE snapshots SET state='Expired' WHERE filename=$1", file)
			}
		}
	}
}
