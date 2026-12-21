#!/usr/bin/env bash
# After a deploy: is each public piece up, and is it the safe configuration?
#   APP_URL=https://... AUTH_URL=https://... DB_REST_URL=https://... \
#   [MEDIA_URL=https://...] scripts/deploy/smoke.sh
# Reads only; signs nobody in and sends no e-mail. Exit 1 lists every failed check.
set -euo pipefail
: "${APP_URL:?}" "${AUTH_URL:?}" "${DB_REST_URL:?}"
APP_URL="${APP_URL%/}"; AUTH_URL="${AUTH_URL%/}"; DB_REST_URL="${DB_REST_URL%/}"; MEDIA_URL="${MEDIA_URL:-}"; MEDIA_URL="${MEDIA_URL%/}"
origin() { printf '%s\n' "$1" | sed -E 's#^(https?://[^/]+).*#\1#'; }
APP_ORIGIN="$(origin "$APP_URL")"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
failed=0
ok() { echo "ok   $*"; }
bad() { echo "FAIL $*"; failed=1; }

# fetch NAME URL [curl args...]: status in $TMP/NAME.code, headers .h, body .b.
fetch() {
  local n="$1" u="$2"; shift 2
  curl -sS --max-time 20 --retry 3 --retry-delay 3 --retry-all-errors -o "$TMP/$n.b" -D "$TMP/$n.h" -w '%{http_code}' "$@" "$u" >"$TMP/$n.code" 2>"$TMP/$n.err" || echo 000 >"$TMP/$n.code"
}
code() { cat "$TMP/$1.code"; }
header() { grep -i "^$2:" "$TMP/$1.h" | tail -1 | cut -d: -f2- | tr -d '\r' | sed 's/^ //'; }

# --- App: served, with the policy this build was made for.
fetch app "$APP_URL/"
if [ "$(code app)" = 200 ] && grep -q '<div id="root">' "$TMP/app.b"; then ok "app: $APP_URL/ serves the app"; else bad "app: $APP_URL/ answered $(code app)"; fi
csp="$(header app content-security-policy)"
case "$csp" in *"script-src 'self'"*) ok "app: Content-Security-Policy present" ;; *) bad "app: no Content-Security-Policy (dist/_headers missing?)" ;; esac
case "$csp" in *"connect-src"*"$(origin "$AUTH_URL")"*) ok "app: policy allows the auth Worker" ;; *) bad "app: policy does not allow $(origin "$AUTH_URL") (built with other settings?)" ;; esac
[ "$(header app x-content-type-options)" = nosniff ] && ok "app: nosniff" || bad "app: no X-Content-Type-Options"
case "$(header app strict-transport-security)" in max-age=*) ok "app: HSTS" ;; *) bad "app: no Strict-Transport-Security" ;; esac
asset="$(grep -oE '/assets/[A-Za-z0-9._-]+\.js' "$TMP/app.b" | head -1 || true)"
if [ -n "$asset" ]; then
  fetch asset "$APP_URL$asset"
  case "$(code asset) $(header asset cache-control)" in "200 "*immutable*) ok "app: $asset cached for good" ;; *) bad "app: $asset answered $(code asset) / $(header asset cache-control)" ;; esac
else bad "app: no script found in the page"; fi
fetch headersfile "$APP_URL/_headers"
grep -q 'Content-Security-Policy' "$TMP/headersfile.b" && bad "app: _headers itself is served" || ok "app: _headers not served"

# --- Auth Worker: up, publishing its signing keys, and only answering the app.
fetch auth_ok "$AUTH_URL/api/auth/ok"
[ "$(code auth_ok)" = 200 ] && ok "auth: /api/auth/ok" || bad "auth: /api/auth/ok answered $(code auth_ok)"
fetch jwks "$AUTH_URL/api/auth/jwks"
if [ "$(code jwks)" = 200 ] && jq -e '.keys | length > 0 and all(has("d") | not)' "$TMP/jwks.b" >/dev/null 2>&1; then
  ok "auth: signing keys published (public parts only)"
else bad "auth: /api/auth/jwks answered $(code jwks) or held no keys (database or Hyperdrive down?)"; fi
fetch cors_app "$AUTH_URL/api/auth/get-session" -X OPTIONS -H "Origin: $APP_ORIGIN" -H 'Access-Control-Request-Method: GET'
[ "$(header cors_app access-control-allow-origin)" = "$APP_ORIGIN" ] && ok "auth: answers the app's origin" || bad "auth: does not allow $APP_ORIGIN (APP_URL/APP_ORIGINS on the Worker?)"
fetch cors_evil "$AUTH_URL/api/auth/get-session" -X OPTIONS -H 'Origin: https://evil.example' -H 'Access-Control-Request-Method: GET'
[ -z "$(header cors_evil access-control-allow-origin)" ] && ok "auth: refuses other origins" || bad "auth: allows https://evil.example"

# --- Database API: reachable, and a visitor without sign-in sees no school.
fetch db "$DB_REST_URL/schools?select=id&limit=1" -H 'Accept: application/json'
case "$(code db)" in
  200) if jq -e 'length == 0' "$TMP/db.b" >/dev/null 2>&1; then ok "db: anonymous visitor sees no schools"; else bad "db: ANONYMOUS VISITOR CAN READ SCHOOLS"; fi ;;
  401|403) ok "db: anonymous visitor refused ($(code db))" ;;
  *) bad "db: $DB_REST_URL answered $(code db)" ;;
esac

# --- Media Worker (optional): up, and only for the app.
if [ -n "$MEDIA_URL" ]; then
  fetch media_cors "$MEDIA_URL/sign" -X OPTIONS -H "Origin: $APP_ORIGIN" -H 'Access-Control-Request-Method: POST'
  [ "$(header media_cors access-control-allow-origin)" = "$APP_ORIGIN" ] && ok "media: answers the app's origin" || bad "media: does not allow $APP_ORIGIN ($(code media_cors))"
  fetch media_anon "$MEDIA_URL/sign" -X POST -H 'Content-Type: application/json' --data '{"path":"x"}'
  [ "$(code media_anon)" = 401 ] && ok "media: signing needs a sign-in" || bad "media: /sign without sign-in answered $(code media_anon)"
fi

[ "$failed" = 0 ] && echo "smoke: all checks passed" || { echo "smoke: FAILED" >&2; exit 1; }
