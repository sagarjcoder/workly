package main

import (
	"net/http"
	"net/mail"
	"strconv"
	"strings"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"golang.org/x/crypto/bcrypt"
)

const userFields = "id,name,email,created_at,updated_at"

func normalizeEmail(raw string) string {
	s := strings.ToLower(field(raw, 3, 180))
	addr, err := mail.ParseAddress(s)
	require(err == nil && addr.Address == s, 400, "Invalid email address")
	return s
}

func hashPassword(s string) string {
	require(len(s) <= 72, 400, "Password exceeds 72 bytes")
	field(s, 8, 72)
	b, err := bcrypt.GenerateFromPassword([]byte(s), bcrypt.DefaultCost)
	check(err)
	return string(b)
}

func (r *request) register() any {
	var in struct{ Name, Email, Password, OrgName, Invite, Code string }
	r.decode(&in)
	email := normalizeEmail(in.Email)
	r.permitSignup(email, in.Invite)
	if r.settings.Mail.Host != "" {
		r.consumeCode(email, "signup", in.Code)
	}
	require(!r.exists("SELECT id FROM users WHERE email=$1", email), 409, "Email already exists")
	user := r.one("INSERT INTO users(name,email,hashed_password,created_at,updated_at) VALUES($1,$2,$3,now(),now()) RETURNING "+userFields,
		field(in.Name, 2, 80), email, hashPassword(in.Password))
	id := user["id"].(int64)
	org := r.newOrg(id, field(in.OrgName, 2, 80))
	if r.URL.Path == "/user" {
		return object{"user": user, "organizationId": org["id"], "organizationSlug": org["slug"]}
	}
	out := r.session(id, email, randomToken())
	out["organizationId"] = org["id"]
	return out
}

func (r *request) login() any {
	var in struct {
		Email, Password string
		Directory       bool
	}
	r.decode(&in)
	email := normalizeEmail(in.Email)
	require(r.guard.allow("login/"+email, 12, 5*time.Minute), 429, "Too many login attempts. Try again later.")
	users := r.rows("SELECT id,hashed_password FROM users WHERE email=$1 FOR SHARE", email)
	require(len(users) == 1, 401, "Invalid email or password")
	if in.Directory {
		require(directoryLogin(email, in.Password), 401, "Directory sign-in failed")
	} else {
		require(len(in.Password) <= 72 && bcrypt.CompareHashAndPassword([]byte(users[0]["hashedPassword"].(string)), []byte(in.Password)) == nil, 401, "Invalid email or password")
	}
	return r.session(users[0]["id"].(int64), email, randomToken())
}

func (r *request) setCookie(value string, age int) {
	r.cookie = &http.Cookie{Name: "refresh_token", Value: value, Path: "/auth", HttpOnly: true, Secure: r.secure, SameSite: r.sameSite, MaxAge: age}
}

func (r *request) session(id int64, email, token string) object {
	now := time.Now()
	version := r.one("SELECT session_version FROM users WHERE id=$1 FOR SHARE", id)["sessionVersion"]
	claims := jwt.MapClaims{"v": version, "sub": strconv.FormatInt(id, 10), "email": email, "iat": now.Unix(), "exp": now.Add(r.access).Unix()}
	access, err := jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString(r.key)
	check(err)
	r.exec("INSERT INTO refresh_tokens(token,user_id,created_at,expires_at) VALUES($1,$2,now(),$3)", token, id, now.Add(r.refresh))
	age := int(r.refresh.Seconds())
	if r.URL.Query().Get("remember") == "false" {
		age = 0 // Make the refresh cookie expire with this browser session.
	}
	r.setCookie(token, age)
	return object{"accessToken": access, "userId": id}
}

func (r *request) refreshSession() any {
	cookie, err := r.Cookie("refresh_token")
	require(err == nil, 401, "Missing refresh token")
	// Use the same lock order as password changes and sign-out on all devices.
	require(r.exists("SELECT u.id FROM users u JOIN refresh_tokens t ON t.user_id=u.id WHERE t.token=$1 AND t.revoked_at IS NULL AND t.expires_at>now() FOR SHARE OF u", cookie.Value), 401, "Invalid or expired refresh token")
	next := randomToken()
	old := r.rows(`UPDATE refresh_tokens t SET revoked_at=now(),replaced_by_token=$1
 FROM users u WHERE t.token=$2 AND t.revoked_at IS NULL AND t.expires_at>now() AND u.id=t.user_id
 RETURNING u.id,u.email`, next, cookie.Value)
	require(len(old) > 0, 401, "Invalid or expired refresh token")
	return r.session(old[0]["id"].(int64), old[0]["email"].(string), next)
}

func (r *request) logout() any {
	if t, err := r.Cookie("refresh_token"); err == nil {
		r.exec("UPDATE refresh_tokens SET revoked_at=now() WHERE token=$1 AND revoked_at IS NULL", t.Value)
	}
	r.setCookie("", -1)
	return nil
}

func (r *request) authenticate() {
	raw, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	require(ok, 401, "Authentication required")
	// JJWT chooses HS256, HS384 or HS512 based on the configured key length.
	t, err := jwt.Parse(raw, func(t *jwt.Token) (any, error) { return r.key, nil },
		jwt.WithValidMethods([]string{"HS256", "HS384", "HS512"}), jwt.WithExpirationRequired())
	require(err == nil && t.Valid, 401, "Invalid or expired access token")
	sub, err := t.Claims.GetSubject()
	require(err == nil, 401, "Invalid subject")
	r.user = parseID(sub)
	users := r.rows("SELECT email,session_version FROM users WHERE id=$1", r.user)
	require(len(users) == 1, 401, "Unknown user")
	version, _ := t.Claims.(jwt.MapClaims)["v"].(float64)
	require(int64(version) == users[0]["sessionVersion"], 401, "Session ended")
	r.email = users[0]["email"].(string)
}

func (r *request) profile() any {
	switch r.Method {
	case "PUT":
		var in struct{ Name, Password *string }
		r.decode(&in)
		var hash *string
		if in.Password != nil {
			s := hashPassword(*in.Password)
			hash = &s
			r.revokeSessions(r.user)
			r.exec("DELETE FROM email_codes WHERE email=$1 AND purpose='reset'", r.email)
		}
		r.exec("UPDATE users SET name=coalesce($1,name),hashed_password=coalesce($2,hashed_password),updated_at=now() WHERE id=$3", optional(in.Name, 2, 80), hash, r.user)
		if hash != nil {
			u := r.one("SELECT "+userFields+" FROM users WHERE id=$1", r.user)
			u["accessToken"] = r.session(r.user, r.email, randomToken())["accessToken"]
			return u
		}
	case "DELETE":
		require(!r.exists("SELECT 1 FROM org_members WHERE user_id=$1 AND role='OWNER'", r.user), 409, "Delete owned organizations first")
		r.exec("DELETE FROM email_codes WHERE email=$1", r.email)
		r.exec("DELETE FROM refresh_tokens WHERE user_id=$1", r.user)
		r.exec("DELETE FROM notifications WHERE user_id=$1", r.user)
		r.exec("DELETE FROM project_members WHERE user_id=$1", r.user)
		r.exec("DELETE FROM org_members WHERE user_id=$1", r.user)
		r.exec("DELETE FROM users WHERE id=$1", r.user)
		r.setCookie("", -1)
		return nil
	}
	return r.one("SELECT "+userFields+" FROM users WHERE id=$1", r.user)
}
