package main

import (
	"net/http/httptest"
	"os"
	"strings"
	"testing"
)

func TestPortalAndStorage(t *testing.T) {
	t.Setenv("WORKLY_STATE", t.TempDir())
	t.Setenv("BUNDLED_DB_PASSWORD_FILE", "/unused")
	t.Setenv("DATABASE_URL", "")
	t.Setenv("DB_URL", "")
	if storageMode() != "bundled" {
		t.Fatal("wrong default DB")
	}
	key := randomToken()
	if err := os.WriteFile(stateFile("setup-key"), []byte(key), 0600); err != nil {
		t.Fatal(err)
	}
	settings := Settings{Registration: "invite", Site: "https://example.test", Database: "postgresql://workly:secret@db/workly?sslmode=verify-full", Mail: Mailer{Host: "private.local", Password: "test-secret"}}
	if !validDSN(settings.Database) || settings.validate() != nil {
		t.Fatal("valid configuration rejected")
	}
	if err := saveSettings(settings); err != nil {
		t.Fatal(err)
	}
	if storageMode() != "external" {
		t.Fatal("would back up an unused database")
	}
	st, err := os.Stat(stateFile("settings.json"))
	if err != nil || st.Mode().Perm() != 0600 {
		t.Fatal("unexpected settings file permissions")
	}
	h := setupHandler(false, settings)
	for _, v := range []string{"", "bad", key} {
		r := httptest.NewRequest("POST", "/setup?action=unlock", nil)
		r.Header.Set("X-Workly-Key", v)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		want := 403
		if v == key {
			want = 200
		}
		if w.Code != want || w.Header().Get("Cache-Control") != "no-store" || strings.Contains(w.Body.String(), "secret") || strings.Contains(w.Body.String(), "private.local") {
			t.Fatal("unexpected unlock response")
		}
	}
}

func TestSetupChecks(t *testing.T) {
	for _, s := range []string{"", "postgresql://db/demo", "postgresql://u@db/demo?sslmode=prefer", "postgresql://u@db/demo?sslmode=disable&user=x"} {
		if validDSN(s) {
			t.Fatal("invalid URL accepted")
		}
	}
	conf := Settings{Site: "https://workly.example", Registration: "open"}
	if conf.validate() == nil {
		t.Fatal("public signup requires verification")
	}
	conf.Registration = "closed"
	if conf.validate() != nil {
		t.Fatal("closed registration requires no mail server")
	}
	conf.Site = "https://workly.example/path"
	if conf.validate() == nil {
		t.Fatal("unexpected path")
	}
}
