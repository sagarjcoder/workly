package main

import (
	"context"
	"crypto/sha256"
	"crypto/tls"
	"errors"
	"fmt"
	"log"
	"net"
	"net/smtp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
)

// SMTP runs on the Workly server. No mailbox credentials reach the web client.
type Mailer struct {
	Host, Port, From, Security, Username, Password string
}

func (m Mailer) connect(ctx context.Context) (*smtp.Client, error) {
	port, err := strconv.Atoi(m.Port)
	if err != nil || port <= 0 || port > 65535 || !validAddress(m.From) || m.Host == "" || strings.ContainsAny(m.Host, "/\r\n ") || (m.Username == "") != (m.Password == "") {
		return nil, errors.New("invalid SMTP configuration")
	}
	d := net.Dialer{Timeout: 4 * time.Second}
	conn, err := d.DialContext(ctx, "tcp", net.JoinHostPort(m.Host, m.Port))
	if err != nil {
		return nil, err
	}
	defer func() {
		if err != nil {
			conn.Close()
		}
	}()
	deadline := time.Now().Add(9 * time.Second)
	if t, ok := ctx.Deadline(); ok && t.Before(deadline) {
		deadline = t
	}
	conn.SetDeadline(deadline)
	cfg := &tls.Config{ServerName: m.Host, MinVersion: tls.VersionTLS12}
	if m.Security == "tls" {
		conn = tls.Client(conn, cfg)
	}
	c, err := smtp.NewClient(conn, m.Host)
	if err != nil {
		return nil, err
	}
	switch m.Security {
	case "starttls":
		err = c.StartTLS(cfg)
	case "tls":
	case "relay":
		if m.Username != "" {
			err = errors.New("authentication requires TLS")
		}
	default:
		err = errors.New("invalid SMTP security mode")
	}
	if err == nil && m.Username != "" {
		err = c.Auth(smtp.PlainAuth("", m.Username, m.Password, m.Host))
	}
	if err == nil {
		err = c.Noop()
	}
	if err != nil {
		return nil, err
	}
	return c, nil
}

func (m Mailer) check(ctx context.Context) error {
	c, err := m.connect(ctx)
	if err == nil {
		c.Close()
	}
	return err
}

func (m Mailer) send(ctx context.Context, to, subject, body string) error {
	if !validAddress(to) || strings.ContainsAny(subject, "\r\n") {
		return errors.New("invalid email")
	}
	c, err := m.connect(ctx)
	if err != nil {
		return err
	}
	defer c.Close()
	if err = c.Mail(m.From); err != nil {
		return err
	}
	if err = c.Rcpt(to); err != nil {
		return err
	}
	w, err := c.Data()
	if err != nil {
		return err
	}
	_, err = fmt.Fprintf(w, "From: Workly <%s>\r\nTo: %s\r\nSubject: %s\r\nDate: %s\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n%s\r\n", m.From, to, subject, time.Now().Format(time.RFC1123Z), body)
	if err != nil {
		return err
	}
	return w.Close()
}

func (r *request) mail(to, subject, body string) {
	if r.settings.Mail.Host != "" {
		r.exec("INSERT INTO mail_jobs(recipient,subject,body) VALUES($1,$2,$3)", to, subject, body)
	}
}

// The queue commits with the action that created it. A crash between delivery
// and commit may result in a duplicate. Expire unsent codes and links promptly.
func (a *app) deliver(ctx context.Context) {
	timer := time.NewTimer(time.Second)
	defer timer.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-timer.C:
		}
		wait := 3 * time.Second
		err := pgx.BeginFunc(ctx, a.db, func(tx pgx.Tx) error {
			var id int64
			var to, subject, body string
			var attempts int
			err := tx.QueryRow(ctx, `SELECT id,recipient,subject,body,attempts FROM mail_jobs WHERE due<=now() ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED`).Scan(&id, &to, &subject, &body, &attempts)
			if errors.Is(err, pgx.ErrNoRows) {
				return nil
			}
			if err != nil {
				return err
			}
			wait = 100 * time.Millisecond
			if a.settings.Mail.send(ctx, to, subject, body) != nil {
				log.Printf("SMTP delivery failed for job %d, attempt %d", id, attempts+1)
				if attempts < 4 {
					_, err = tx.Exec(ctx, "UPDATE mail_jobs SET attempts=attempts+1,due=now()+($1::int * interval '1 second') WHERE id=$2", 10<<attempts, id)
					return err
				}
			}
			_, err = tx.Exec(ctx, "DELETE FROM mail_jobs WHERE id=$1", id)
			return err
		})
		if err != nil && ctx.Err() == nil {
			log.Print("Cannot process mail queue")
			wait = 10 * time.Second
		}
		timer.Reset(wait)
	}
}

type quota struct {
	n     int
	until time.Time
}
type throttle struct {
	mu      sync.Mutex
	entries map[string]quota
}

func (t *throttle) allow(key string, limit int, window time.Duration) bool {
	if host, _, err := net.SplitHostPort(key); err == nil {
		key = host
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.entries == nil {
		t.entries = make(map[string]quota)
	}
	now := time.Now()
	if len(t.entries) >= 4096 {
		for k, v := range t.entries {
			if now.After(v.until) {
				delete(t.entries, k)
			}
		}
		if _, ok := t.entries[key]; !ok && len(t.entries) >= 4096 {
			return false
		}
	}
	q := t.entries[key]
	if now.After(q.until) {
		q = quota{until: now.Add(window)}
	}
	if q.n >= limit {
		return false
	}
	q.n++
	t.entries[key] = q
	return true
}

func (r *request) options() any {
	mode := r.settings.Registration
	if mode == "" {
		mode = "open"
	}
	return object{"registration": mode, "email": r.settings.Mail.Host != ""}
}
func (r *request) permitSignup(email, token string) {
	switch r.settings.Registration {
	case "closed":
		require(false, 403, "Account creation is disabled.")
	case "invite":
		require(len(token) == 64 && r.exists("SELECT 1 FROM invites WHERE invited_email=$1 AND token=$2 AND status='PENDING' AND expires_at>now() FOR UPDATE", email, token), 403, "Open a valid invitation and use the invited address.")
	}
}

func (r *request) issueCode() any {
	var in struct{ Email, Purpose, Invite string }
	r.decode(&in)
	email := normalizeEmail(in.Email)
	purpose := choice(in.Purpose, "signup", "reset")
	require(r.settings.Mail.Host != "", 400, "Email is not configured on this server.")
	require(r.guard.allow("send/"+email, 4, 10*time.Minute), 429, "Wait before requesting another code.")
	if purpose == "signup" {
		r.permitSignup(email, in.Invite)
	}
	if (purpose == "reset") == r.exists("SELECT 1 FROM users WHERE email=$1", email) {
		code := randomToken()[:12]
		digest := sha256.Sum256([]byte(code))
		r.exec("DELETE FROM email_codes WHERE expires<=now()")
		r.exec(`INSERT INTO email_codes(email,purpose,digest,expires) VALUES($1,$2,$3,now()+interval '15 minutes')
    ON CONFLICT(email,purpose) DO UPDATE SET digest=excluded.digest,expires=excluded.expires`, email, purpose, digest[:])
		reason := "verify your email address"
		if purpose == "reset" {
			reason = "reset your password"
		}
		r.mail(email, "Your Workly code", "Use this code to "+reason+" at "+r.settings.Site+".\r\n\r\n"+code+"\r\n\r\nIt expires in 15 minutes. Ignore this message if you did not request it.")
	}
	return object{"ok": true}
}

func (r *request) consumeCode(email, purpose, code string) {
	require(r.guard.allow("check/"+email, 10, 10*time.Minute), 429, "Too many attempts. Try later.")
	digest := sha256.Sum256([]byte(strings.ToLower(strings.TrimSpace(code))))
	require(r.exec("DELETE FROM email_codes WHERE email=$1 AND purpose=$2 AND digest=$3 AND expires>now()", email, purpose, digest[:]) == 1, 400, "Invalid or expired code. Request a new one.")
}

func (r *request) resetPassword() any {
	var in struct{ Email, Code, Password string }
	r.decode(&in)
	email := normalizeEmail(in.Email)
	require(r.settings.Mail.Host != "", 400, "Email is not configured.")
	r.consumeCode(email, "reset", in.Code)
	id := r.one("UPDATE users SET hashed_password=$1,updated_at=now() WHERE email=$2 RETURNING id", hashPassword(in.Password), email)["id"].(int64)
	r.revokeSessions(id)
	return object{"ok": true}
}

func (r *request) revokeSessions(id int64) {
	r.exec("UPDATE users SET session_version=session_version+1 WHERE id=$1", id)
	r.exec("DELETE FROM refresh_tokens WHERE user_id=$1", id)
	r.setCookie("", -1)
}
func (r *request) logoutAll() any { r.revokeSessions(r.user); return object{"ok": true} }
