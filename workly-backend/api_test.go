package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"regexp"
	"strings"
	"testing"
)

func TestOpenAPIPaths(t *testing.T) {
	var doc struct {
		Paths map[string]map[string]json.RawMessage
	}
	if err := json.Unmarshal(spec, &doc); err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	new(app).routes(mux)
	params := regexp.MustCompile(`\{[^}]+\}`)
	count := 0
	for path, operations := range doc.Paths {
		for method := range operations {
			count++
			req := httptest.NewRequest(strings.ToUpper(method), params.ReplaceAllString(path, "1"), nil)
			_, pattern := mux.Handler(req)
			if pattern != req.Method+" "+path {
				t.Errorf("%s %s resolved to %q", req.Method, path, pattern)
			}
		}
	}
	if count < 61 {
		t.Errorf("Missing legacy operations, found %d", count)
	}
}

func TestEventID(t *testing.T) {
	if got := eventID(42).String(); got != "566f4928-15a0-32df-bd24-34fd8b24f665" {
		t.Fatalf("Incompatible event ID %s", got)
	}
}

func TestSlug(t *testing.T) {
	for in, want := range map[string]string{"Product & Design": "product-design", "---": "org", "Café": "cafe"} {
		if got := slug(in, "org"); got != want {
			t.Errorf("slug(%q)=%q", in, got)
		}
	}
}

func TestOrigin(t *testing.T) {
	t.Setenv("CORS_ORIGIN", "https://workly.example")
	t.Setenv("FRONTEND_URL", "")
	h := new(app).handler()
	for _, origin := range []string{"https://workly.example", "https://other.example"} {
		req := httptest.NewRequest("OPTIONS", "/user", nil)
		req.Header.Set("Origin", origin)
		res := httptest.NewRecorder()
		h.ServeHTTP(res, req)
		allowed := res.Header().Get("Access-Control-Allow-Origin") == origin
		if allowed != (origin == "https://workly.example") {
			t.Errorf("unexpected CORS response for %q", origin)
		}
	}
}
