#!/usr/bin/env bash
# Creates one customer and one admin account in a LOCAL development stack.
#
# Requirements:
#   - `docker compose up -d` is running from the repo root.
#   - The api container runs with DEMO_MODE=true and OTP_DELIVERY_MODE=demo, so
#     the sign-up code is returned by the API instead of being emailed.
#     (Put both in your local .env, then `docker compose up -d` again.)
#
# Passwords are random per run and printed once. Override with
# TEST_CUSTOMER_PASSWORD / TEST_ADMIN_PASSWORD (8-72 characters).
#
# NEVER run this against the NAS or any database that holds real customers.
set -euo pipefail
cd "$(dirname "$0")/.."

API="${TEST_API_URL:-http://127.0.0.1:8088/api/v1}"
case "$API" in
  http://127.0.0.1:*|http://localhost:*) ;;
  *) echo "Refusing: TEST_API_URL must be a local address." >&2; exit 1 ;;
esac

CUSTOMER_EMAIL="${TEST_CUSTOMER_EMAIL:-customer.test@example.com}"
ADMIN_EMAIL="${TEST_ADMIN_EMAIL:-admin.test@example.com}"
CUSTOMER_PASSWORD="${TEST_CUSTOMER_PASSWORD:-$(openssl rand -base64 18)}"
ADMIN_PASSWORD_VALUE="${TEST_ADMIN_PASSWORD:-$(openssl rand -base64 18)}"

# SQL is read from stdin because psql only expands :'var' there, not with -c.
psql_email() { # email  (SQL on stdin)
  docker compose exec -T postgres psql -U riverlife -d riverlife -qtA -v ON_ERROR_STOP=1 -v "e=$1"
}

user_exists() {
  local n
  n=$(psql_email "$1" <<<"SELECT count(*) FROM users WHERE email = lower(:'e');") || {
    echo "Database check failed. Is the stack running (docker compose up -d)?" >&2
    exit 1
  }
  [ "$n" != "0" ]
}

signup() { # email name password
  local email="$1" name="$2" password="$3" body code
  body=$(jq -n --arg e "$email" --arg n "$name" --arg p "$password" '{email:$e,name:$n,password:$p}')
  code=$(curl -fsS -X POST "$API/auth/signup/request" -H 'Content-Type: application/json' -d "$body" | jq -r '.demo_code // empty')
  if [ -z "$code" ]; then
    echo "No demo_code returned. Set DEMO_MODE=true and OTP_DELIVERY_MODE=demo in .env and recreate the api container." >&2
    exit 1
  fi
  curl -fsS -o /dev/null -X POST "$API/auth/signup/verify" -H 'Content-Type: application/json' \
    -d "$(jq -n --arg e "$email" --arg c "$code" '{email:$e,code:$c}')"
}

created_customer=0
created_admin=0

if user_exists "$CUSTOMER_EMAIL"; then
  echo "Customer $CUSTOMER_EMAIL already exists; password unchanged."
else
  signup "$CUSTOMER_EMAIL" "Test Customer" "$CUSTOMER_PASSWORD"; created_customer=1
fi

if user_exists "$ADMIN_EMAIL"; then
  echo "Admin $ADMIN_EMAIL already exists; password unchanged."
else
  # The per-address OTP cooldown is per email, so back-to-back sign-ups are fine.
  signup "$ADMIN_EMAIL" "Test Admin" "$ADMIN_PASSWORD_VALUE"; created_admin=1
fi

psql_email "$ADMIN_EMAIL" >/dev/null <<<"UPDATE users SET role='admin', updated_at=now() WHERE email=lower(:'e');"

echo
echo "Local test accounts (log in at http://localhost:5173 or :3000):"
echo "  customer: $CUSTOMER_EMAIL  $( [ $created_customer = 1 ] && echo "password: $CUSTOMER_PASSWORD" || echo "(existing)")"
echo "  admin:    $ADMIN_EMAIL  $( [ $created_admin = 1 ] && echo "password: $ADMIN_PASSWORD_VALUE" || echo "(existing, role set to admin)")"
