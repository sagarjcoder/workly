package main

import (
	"context"
	"crypto/rand"
	_ "embed"
	"encoding/hex"
	"errors"
	"fmt"
	"log"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	swagger "github.com/swaggo/files/v2"
)

//go:embed schema.sql
var schema string

//go:embed openapi.json
var spec []byte

type app struct {
	db                      *pgxpool.Pool
	key                     []byte
	access, refresh, invite time.Duration
	secure                  bool
	sameSite                http.SameSite
	topic                   string
}

func env(name, fallback string) string {
	if s := os.Getenv(name); s != "" {
		return s
	}
	return fallback
}

func number(name string, fallback int) int {
	n, err := strconv.Atoi(env(name, strconv.Itoa(fallback)))
	if err != nil || n <= 0 {
		log.Fatalf("%s must be a positive integer", name)
	}
	return n
}

func enabled(name string, fallback bool) bool {
	b, err := strconv.ParseBool(env(name, strconv.FormatBool(fallback)))
	if err != nil {
		log.Fatalf("%s must be true or false", name)
	}
	return b
}

func randomToken() string {
	var b [32]byte
	rand.Read(b[:])
	return hex.EncodeToString(b[:])
}

func secret(name string) string {
	if v := os.Getenv(name); v != "" {
		return v
	}
	if file := os.Getenv(name + "_FILE"); file != "" {
		b, err := os.ReadFile(file)
		if err != nil {
			log.Fatal(err)
		}
		return strings.TrimSpace(string(b))
	}
	return ""
}

func database(ctx context.Context) *pgxpool.Pool {
	dsn := env("DATABASE_URL", os.Getenv("DB_URL"))
	bundled := dsn == "" && os.Getenv("BUNDLED_DB_PASSWORD_FILE") != ""
	if bundled {
		dsn = "postgresql://postgres@postgres:5432/workly?sslmode=disable"
	}
	if dsn == "" {
		log.Fatal("Set DATABASE_URL to a PostgreSQL URL")
	}
	cfg, err := pgxpool.ParseConfig(strings.TrimPrefix(dsn, "jdbc:"))
	if err != nil {
		log.Fatal("Invalid PostgreSQL URL")
	}
	cfg.ConnConfig.User = env("DB_USERNAME", cfg.ConnConfig.User)
	if bundled {
		cfg.ConnConfig.Password = secret("BUNDLED_DB_PASSWORD")
	}
	if pass := secret("DB_PASSWORD"); pass != "" {
		cfg.ConnConfig.Password = pass
	}
	cfg.ConnConfig.RuntimeParams["timezone"] = "UTC"
	db, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		log.Fatal("Cannot initialize PostgreSQL pool")
	}
	for i := 0; ; i++ {
		if db.Ping(ctx) == nil {
			break
		}
		if i >= 30 || ctx.Err() != nil {
			log.Fatal("PostgreSQL unavailable. Check URL, credentials and TLS settings")
		}
		time.Sleep(2 * time.Second)
	}
	if err = migrate(ctx, db); err != nil {
		log.Fatal("Schema migration failed: ", err)
	}
	return db
}

func migrate(ctx context.Context, db *pgxpool.Pool) error {
	return pgx.BeginFunc(ctx, db, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, "SELECT pg_advisory_xact_lock(873240121)"); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, schema)
		return err
	})
}

func (a *app) handler() http.Handler {
	mux := http.NewServeMux()
	a.routes(mux)
	mux.HandleFunc("GET /health", a.health)
	mux.HandleFunc("GET /v3/api-docs", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.Write(spec)
	})
	mux.Handle("GET /swagger-ui/", http.StripPrefix("/swagger-ui/", http.FileServerFS(swagger.FS)))
	mux.HandleFunc("GET /swagger-ui/swagger-initializer.js", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/javascript")
		fmt.Fprint(w, `window.onload=()=>SwaggerUIBundle({url:"/v3/api-docs",dom_id:"#swagger-ui",validatorUrl:null});`)
	})
	mux.Handle("GET /swagger-ui.html", http.RedirectHandler("/swagger-ui/", 302))
	// Single public origin preserves the /auth cookie path and the existing API.
	if address := os.Getenv("FRONTEND_URL"); address != "" {
		target, err := url.Parse(address)
		if err != nil || target.Host == "" {
			log.Fatal("Invalid FRONTEND_URL")
		}
		proxy := &httputil.ReverseProxy{Rewrite: func(p *httputil.ProxyRequest) {
			p.SetURL(target)
			p.Out.Host = p.In.Host
			p.SetXForwarded()
		}}
		proxy.ErrorHandler = func(w http.ResponseWriter, r *http.Request, err error) {
			if !errors.Is(err, context.Canceled) {
				log.Printf("Frontend unavailable: %v", err)
				http.Error(w, "Frontend unavailable", 502)
			}
		}
		mux.Handle("/", proxy)
	}
	origin := os.Getenv("CORS_ORIGIN")
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if origin != "" && r.Header.Get("Origin") == origin {
			w.Header().Set("Vary", "Origin")
			w.Header().Set("Access-Control-Allow-Origin", origin)
			w.Header().Set("Access-Control-Allow-Credentials", "true")
			w.Header().Set("Access-Control-Allow-Headers", "Authorization, Content-Type")
			w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
			if r.Method == "OPTIONS" {
				w.WriteHeader(204)
				return
			}
		}
		mux.ServeHTTP(w, r)
	})
}

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	key := secret("JWT_SECRET")
	if len(key) < 32 || strings.HasPrefix(key, "CHANGE_ME") {
		log.Fatal("Set JWT_SECRET to a random secret of at least 32 bytes")
	}
	a := app{key: []byte(key), access: time.Duration(number("JWT_ACCESS_MINUTES", 15)) * time.Minute,
		refresh: time.Duration(number("JWT_REFRESH_DAYS", 14)) * 24 * time.Hour, invite: time.Duration(number("INVITE_DAYS", 7)) * 24 * time.Hour,
		secure: enabled("COOKIE_SECURE", false)}
	a.sameSite = map[string]http.SameSite{"strict": http.SameSiteStrictMode, "lax": http.SameSiteLaxMode, "none": http.SameSiteNoneMode}[strings.ToLower(env("COOKIE_SAME_SITE", "Strict"))]
	if a.sameSite == 0 || (a.sameSite == http.SameSiteNoneMode && !a.secure) {
		log.Fatal("Invalid COOKIE_SAME_SITE or missing COOKIE_SECURE for None")
	}
	a.db = database(ctx)
	defer a.db.Close()
	if enabled("KAFKA_ENABLED", os.Getenv("KAFKA_BOOTSTRAP_SERVERS") != "") {
		a.topic = env("KAFKA_TOPIC_ORG_EVENTS", "org.events")
		consume := enabled("KAFKA_CONSUME", true)
		client := kafkaClient(a.topic, consume)
		if consume {
			go a.consume(ctx, client)
		}
		defer client.Close()
		go a.publish(ctx, client)
	}
	if address := os.Getenv("MANAGEMENT_ADDR"); address != "" {
		management := http.Server{Addr: address, Handler: a.management(), ReadHeaderTimeout: 5 * time.Second, WriteTimeout: 10 * time.Second}
		defer management.Close()
		go func() {
			if err := management.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
				log.Print("Management: ", err)
			}
		}()
	}
	srv := http.Server{Addr: env("LISTEN_ADDR", ":8080"), Handler: a.handler(), ReadHeaderTimeout: 10 * time.Second, ReadTimeout: 30 * time.Second, WriteTimeout: 60 * time.Second, IdleTimeout: 90 * time.Second}
	go func() {
		log.Print("Workly listening on ", srv.Addr)
		if err := srv.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
			log.Fatal(err)
		}
	}()
	<-ctx.Done()
	shutdown, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := srv.Shutdown(shutdown); err != nil {
		log.Print(err)
	}
}
