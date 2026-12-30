package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"runtime"
	"time"
)

func (a *app) health(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
	defer cancel()
	w.Header().Set("Content-Type", "application/json")
	if a.db.Ping(ctx) != nil {
		w.WriteHeader(503)
		fmt.Fprint(w, `{"status":"DOWN"}`)
		return
	}
	fmt.Fprint(w, `{"status":"UP"}`)
}

// Management is separate from the public listener and stays inside Compose.
func (a *app) management() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /actuator/health", a.health)
	mux.HandleFunc("GET /actuator/info", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(object{"app": "Workly", "go": runtime.Version()})
	})
	metrics := func(w http.ResponseWriter, r *http.Request) {
		pool := a.db.Stat()
		values := map[string]int64{"workly_postgres_connections": int64(pool.TotalConns()), "workly_postgres_in_use": int64(pool.AcquiredConns()), "workly_goroutines": int64(runtime.NumGoroutine())}
		if r.URL.Path == "/actuator/metrics" {
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(values)
			return
		}
		w.Header().Set("Content-Type", "text/plain; version=0.0.4")
		for name, v := range values {
			fmt.Fprintf(w, "# TYPE %s gauge\n%s %d\n", name, name, v)
		}
	}
	mux.HandleFunc("GET /actuator/metrics", metrics)
	mux.HandleFunc("GET /actuator/prometheus", metrics)
	return mux
}
