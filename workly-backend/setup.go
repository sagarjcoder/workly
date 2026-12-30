package main

import (
	"context"
	"crypto/subtle"
	_ "embed"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"net/mail"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

//go:embed setup.html
var setupPage []byte

type Settings struct {
	Database, Site, Registration string
	Mail                         Mailer
	Kafka                        Broker
}

type setupInput struct {
	Settings
	KeepMail, KeepKafka, Existing     bool
	Owner, Email, Password, Workspace string
}

func stateFile(file string) string { return filepath.Join(os.Getenv("WORKLY_STATE"), file) }

// The backup command must never mistake an unused local cluster for the active one.
func storageMode() string {
	if os.Getenv("DATABASE_URL") != "" || os.Getenv("DB_URL") != "" || os.Getenv("BUNDLED_DB_PASSWORD_FILE") == "" {
		return "external"
	}
	raw, err := os.ReadFile(stateFile("settings.json"))
	if os.IsNotExist(err) {
		return "bundled"
	}
	var s Settings
	if err != nil || json.Unmarshal(raw, &s) != nil || s.Registration == "" {
		log.Fatal("Cannot determine storage mode")
	}
	if s.Database != "" {
		return "external"
	}
	return "bundled"
}

func (a *app) configure(ctx context.Context) bool {
	mode := env("WORKLY_SETUP", "auto")
	if mode != "auto" && mode != "off" && mode != "required" {
		log.Fatal("Invalid WORKLY_SETUP mode")
	}
	if os.Getenv("WORKLY_STATE") == "" {
		if mode == "required" {
			log.Fatal("WORKLY_STATE required for setup")
		}
		return true
	}
	data, err := os.ReadFile(stateFile("settings.json"))
	if err == nil {
		if json.Unmarshal(data, &a.settings) != nil || a.settings.Registration == "" {
			log.Fatal("Invalid instance settings. Restore settings.json")
		}
	} else if !os.IsNotExist(err) {
		log.Fatal("Cannot read instance settings")
	} else {
		_, err = os.Stat(stateFile("fresh"))
		if err != nil && !os.IsNotExist(err) {
			log.Fatal("Cannot check instance state")
		}
		if mode == "off" || (mode == "auto" && os.IsNotExist(err)) {
			return true
		}
		// A separate listener keeps the application and its APIs unavailable until
		// the operator has connected storage and provisioned the first workspace.
		done := make(chan struct{})
		portal := setupHandler(true, Settings{})
		mux := http.NewServeMux()
		mux.HandleFunc("/setup", func(w http.ResponseWriter, r *http.Request) {
			portal.ServeHTTP(w, r)
			if r.Method == "POST" && r.URL.Query().Get("action") == "save" && w.Header().Get("X-Workly-Saved") == "yes" {
				select {
				case <-done:
				default:
					close(done)
				}
			}
		})
		mux.HandleFunc("GET /health", func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			w.Write([]byte(`{"status":"SETUP"}`))
		})
		mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
			if r.Method != "GET" && r.Method != "HEAD" {
				http.Error(w, "Server setup required", 503)
				return
			}
			http.Redirect(w, r, "/setup", http.StatusTemporaryRedirect)
		})
		srv := http.Server{Addr: env("LISTEN_ADDR", ":8080"), Handler: mux, ReadTimeout: 12 * time.Second, WriteTimeout: 60 * time.Second, IdleTimeout: 30 * time.Second}
		go func() {
			if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
				log.Fatal(err)
			}
		}()
		log.Print("Open /setup. Read the operator key with docker compose exec backend cat /var/lib/workly/setup-key")
		select {
		case <-ctx.Done():
			srv.Close()
			return false
		case <-done:
		}
		stop, cancel := context.WithTimeout(ctx, 10*time.Second)
		defer cancel()
		if srv.Shutdown(stop) != nil {
			srv.Close()
		}
		return a.configure(ctx)
	}
	if strings.HasPrefix(a.settings.Site, "https://") {
		a.secure = true
	}
	return true
}

func validAddress(s string) bool {
	a, err := mail.ParseAddress(s)
	return err == nil && a.Address == s && !strings.ContainsAny(s, "\r\n") && len(s) <= 180
}

func validDSN(s string) bool {
	u, err := url.Parse(s)
	if err != nil || (u.Scheme != "postgres" && u.Scheme != "postgresql") || u.Hostname() == "" || u.User == nil || u.User.Username() == "" || len(u.Path) < 2 || u.Fragment != "" {
		return false
	}
	params, err := url.ParseQuery(u.RawQuery)
	if err != nil || len(params) != 1 || len(params["sslmode"]) != 1 {
		return false
	}
	switch params.Get("sslmode") {
	case "verify-full", "disable":
		return true
	}
	return false
}

func (s Settings) checkDatabase(ctx context.Context) (*pgxpool.Pool, error) {
	if s.Database != "" && !validDSN(s.Database) {
		return nil, errors.New("Use a PostgreSQL URL with user, database and ?sslmode=verify-full or ?sslmode=disable for a private network.")
	}
	db, err := pool(ctx, s.Database)
	if err != nil {
		return nil, errors.New("Enter a database URL or enable bundled PostgreSQL.")
	}
	var ok bool
	err = db.QueryRow(ctx, "SELECT has_schema_privilege(current_schema(), 'CREATE')").Scan(&ok)
	if err != nil || !ok {
		db.Close()
		return nil, errors.New("PostgreSQL check failed. Check the host, credentials, TLS and schema permissions.")
	}
	return db, nil
}

var topicName = regexp.MustCompile(`^[A-Za-z0-9._-]{1,249}$`)

func (s Settings) checkBroker(ctx context.Context) error {
	b := s.Kafka
	if b.Servers == "" {
		return nil
	}
	if !topicName.MatchString(b.Topic) || b.Topic == "." || b.Topic == ".." {
		return errors.New("Enter a valid Kafka topic.")
	}
	if b.Protocol != "SASL_SSL" && (b.Username != "" || b.Password != "") {
		return errors.New("Select SASL over TLS for Kafka credentials.")
	}
	client, err := b.client(false)
	if err != nil {
		return errors.New("Check the Kafka brokers and security options.")
	}
	defer client.Close()
	if client.Ping(ctx) != nil {
		return errors.New("Kafka did not answer. Check broker addresses, authentication and TLS.")
	}
	return nil
}

func (s Settings) validate() error {
	u, err := url.Parse(s.Site)
	if err != nil || u.Hostname() == "" || (u.Scheme != "https" && u.Scheme != "http") || u.Path != "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || strings.ContainsAny(s.Site, "\r\n") {
		return errors.New("Enter the public Workly address with http or https and no path.")
	}
	if s.Registration != "invite" && s.Registration != "open" && s.Registration != "closed" {
		return errors.New("Choose a registration policy.")
	}
	if s.Registration == "open" && s.Mail.Host == "" {
		return errors.New("Open registration requires email verification. Connect SMTP or choose invitations only.")
	}
	return nil
}

func saveSettings(s Settings) error {
	raw, err := json.Marshal(s)
	if err != nil {
		return err
	}
	f, err := os.CreateTemp(os.Getenv("WORKLY_STATE"), ".settings-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	if _, err = f.Write(raw); err == nil {
		err = f.Sync()
	}
	if e := f.Close(); err == nil {
		err = e
	}
	if err != nil {
		return err
	}
	return os.Rename(f.Name(), stateFile("settings.json"))
}

func (in setupInput) install(ctx context.Context, db *pgxpool.Pool) error {
	if err := migrate(ctx, db); err != nil {
		return errors.New("Cannot apply the Workly schema. Check permissions and the database version.")
	}
	return pgx.BeginFunc(ctx, db, func(tx pgx.Tx) error {
		r := request{tx: tx, Request: (&http.Request{}).WithContext(ctx)}
		r.exec("LOCK TABLE users IN SHARE ROW EXCLUSIVE MODE")
		if r.exists("SELECT 1 FROM users LIMIT 1") {
			if !in.Existing {
				return errors.New("This database has users. Select an existing installation to keep its accounts.")
			}
			return nil
		}
		if in.Existing {
			return errors.New("No users found. Create your first workspace instead.")
		}
		field(in.Password, 12, 72)
		email := normalizeEmail(in.Email)
		id := r.one("INSERT INTO users(name,email,hashed_password,created_at,updated_at) VALUES($1,$2,$3,now(),now()) RETURNING id", field(in.Owner, 2, 80), email, hashPassword(in.Password))["id"].(int64)
		r.newOrg(id, field(in.Workspace, 2, 80))
		return nil
	})
}

func setupHandler(first bool, initial Settings) http.Handler {
	var mu sync.Mutex
	saved := false
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
		if r.Method == "GET" {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.Write(setupPage)
			return
		}
		fail := func(msg string) { http.Error(w, msg, 400) }
		key, err := os.ReadFile(stateFile("setup-key"))
		if r.Method != "POST" || err != nil || len(strings.TrimSpace(string(key))) < 32 || subtle.ConstantTimeCompare([]byte(strings.TrimSpace(string(key))), []byte(r.Header.Get("X-Workly-Key"))) != 1 {
			http.Error(w, "Check the operator key on your server.", 403)
			return
		}
		if !mu.TryLock() {
			http.Error(w, "Another check is in progress.", 409)
			return
		}
		defer mu.Unlock()
		if saved {
			http.Error(w, "Settings saved. Reload after the backend restarts.", 409)
			return
		}
		defer func() {
			if v := recover(); v != nil {
				if e, ok := v.(failure); ok && e.status < 500 {
					fail(e.message)
				} else {
					fail("Setup could not finish. Check database permissions and retry.")
				}
			}
		}()
		action := r.URL.Query().Get("action")
		external := os.Getenv("DATABASE_URL") != "" || os.Getenv("DB_URL") != ""
		brokerEnv := os.Getenv("KAFKA_BOOTSTRAP_SERVERS") != "" || os.Getenv("KAFKA_ENABLED") != ""
		if action == "unlock" {
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(object{"first": first, "external": external || initial.Database != "", "bundled": os.Getenv("BUNDLED_DB_PASSWORD_FILE") != "", "brokerEnv": brokerEnv, "mail": initial.Mail.Host != "", "broker": initial.Kafka.Servers != "", "site": initial.Site, "policy": initial.Registration})
			return
		}
		var in setupInput
		dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 32768))
		dec.DisallowUnknownFields()
		if dec.Decode(&in) != nil {
			fail("Invalid settings.")
			return
		}
		if !first || external {
			in.Database = initial.Database
		}
		if in.KeepMail {
			in.Mail = initial.Mail
		}
		if in.KeepKafka {
			in.Kafka = initial.Kafka
		}
		if brokerEnv {
			in.Kafka = Broker{}
		}
		if in.Mail.Host == "" {
			in.Mail = Mailer{}
		}
		if in.Kafka.Servers == "" {
			in.Kafka = Broker{}
		}
		ctx, cancel := context.WithTimeout(r.Context(), 35*time.Second)
		defer cancel()
		if action == "smtp" {
			if in.Mail.Host == "" || !validAddress(in.Email) {
				fail("Enter the mail server and a valid recipient.")
				return
			}
			if in.Mail.send(ctx, in.Email, "Workly mail test", "Your Workly server can send mail using this connector.") != nil {
				fail("Test message failed. Check SMTP settings, sender and TLS.")
				return
			}
		} else if action == "kafka" {
			if in.Kafka.Servers == "" {
				fail("Enter a broker address.")
				return
			}
			if err = in.checkBroker(ctx); err != nil {
				fail(err.Error())
				return
			}
		} else if action == "database" || action == "save" {
			db, err := in.checkDatabase(ctx)
			if err != nil {
				fail(err.Error())
				return
			}
			defer db.Close()
			if action == "save" {
				if err = in.validate(); err != nil {
					fail(err.Error())
					return
				}
				if in.Mail.Host != "" && in.Mail.check(ctx) != nil {
					fail("SMTP check failed. Check the server, login and TLS.")
					return
				}
				if err = in.checkBroker(ctx); err != nil {
					fail(err.Error())
					return
				}
				if first {
					if err = in.install(ctx, db); err != nil {
						fail(err.Error())
						return
					}
				}
				if saveSettings(in.Settings) != nil {
					fail("Could not write settings. Check the instance volume and free space.")
					return
				}
				saved = true
				w.Header().Set("X-Workly-Saved", "yes")
			}
		} else {
			fail("Unknown action.")
			return
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(object{"ok": true})
	})
}
