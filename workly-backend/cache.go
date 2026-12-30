package main

import (
	"encoding/json"
	"fmt"
	"log"
	"os"
	"time"

	"github.com/redis/go-redis/v9"
)

// The cache is optional. Authorization always runs against PostgreSQL first.
// Scope to this process and a committed project revision so a restored copy
// of a database can never pick up stale data from another instance.
type boardCache struct {
	client    *redis.Client
	namespace string
}

func openCache() *boardCache {
	raw := os.Getenv("WORKLY_REDIS_URL")
	if raw == "" {
		return nil
	}
	cfg, err := redis.ParseURL(raw)
	if err != nil {
		log.Print("Invalid Redis configuration, caching disabled")
		return nil
	}
	cfg.DialTimeout = 300 * time.Millisecond
	cfg.ReadTimeout = 300 * time.Millisecond
	cfg.WriteTimeout = 300 * time.Millisecond
	cfg.MaxRetries = -1
	cfg.PoolSize = 4
	return &boardCache{client: redis.NewClient(cfg), namespace: randomToken()[:20]}
}
func (r *request) cachedBoard() any {
	rev := r.one("SELECT revision FROM projects WHERE id=$1", r.project)["revision"]
	key := fmt.Sprintf("workly:%s:board:%d:%v", r.cache.namespace, r.project, rev)
	raw, err := r.cache.client.Get(r.Context(), key).Bytes()
	if err == nil && json.Valid(raw) {
		return json.RawMessage(raw)
	}
	result := r.rows(issueQuery+"AND NOT i.archived ORDER BY i.created_at DESC,i.id DESC", r.project)
	if err == redis.Nil {
		if b, e := json.Marshal(result); e == nil && len(b) <= 2<<20 {
			r.cache.client.Set(r.Context(), key, b, 45*time.Second)
		}
	}
	return result
}
