package main

import (
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
)

func TestBackupScope(t *testing.T) {
	t.Setenv("DATABASE_URL", "")
	t.Setenv("DB_URL", "")
	t.Setenv("BUNDLED_DB_PASSWORD_FILE", "/run/secrets/example")
	a := new(app)
	if a.activeStorage() != "bundled" {
		t.Fatal("Local database was not detected")
	}
	a.settings.Database = "postgres://remote/workly"
	if a.activeStorage() != "external" {
		t.Fatal("Saved connection must disable local dumps")
	}
	a.settings.Database = ""
	t.Setenv("DATABASE_URL", "postgres://remote/workly")
	if a.activeStorage() != "external" {
		t.Fatal("External connection must disable local dumps")
	}
}

func TestPrivateEndpointsRejectMissingCredentials(t *testing.T) {
	t.Setenv("WORKLY_STATE", t.TempDir())
	if err := os.WriteFile(stateFile("setup-key"), []byte(strings.Repeat("x", 48)), 0600); err != nil {
		t.Fatal(err)
	}
	a := new(app)
	for _, action := range []string{"status", "backup", "download", "save", "updates"} {
		w := httptest.NewRecorder()
		q := httptest.NewRequest(http.MethodPost, "/server/control", strings.NewReader(`{"action":"`+action+`"}`))
		q.Header.Set("X-Workly-Key", "invalid")
		a.control(w, q)
		if w.Code != 403 || w.Header().Get("Cache-Control") != "no-store" {
			t.Errorf("Unprotected action %s", action)
		}
	}
	t.Setenv("WORKLY_GIT_SECRET", strings.Repeat("k", 32))
	t.Setenv("WORKLY_GIT_PROJECT", "1")
	for _, provider := range []string{"", "github", "gitlab"} {
		t.Setenv("WORKLY_GIT_PROVIDER", provider)
		w := httptest.NewRecorder()
		a.receiveChange(w, httptest.NewRequest(http.MethodPost, "/hooks/git", strings.NewReader("{}")))
		want := 403
		if provider == "" {
			want = 404
		}
		if w.Code != want {
			t.Errorf("Unexpected response for %q: %d", provider, w.Code)
		}
	}
}

func TestOptionalConnectorsFailClosed(t *testing.T) {
	t.Setenv("WORKLY_REDIS_URL", "invalid")
	if openCache() != nil {
		t.Fatal("Invalid Redis endpoint was accepted")
	}
	t.Setenv("WORKLY_LDAPS_DOMAIN", "example.test")
	t.Setenv("WORKLY_LDAPS_URL", "ldap://localhost")
	if directoryLogin("someone@example.test", "password") {
		t.Fatal("Plaintext LDAP accepted")
	}
	t.Setenv("WORKLY_LDAPS_URL", "ldaps://localhost")
	if directoryLogin("someone@another.test", "password") || directoryLogin("someone@example.test", "") {
		t.Fatal("Directory checks failed")
	}
}
