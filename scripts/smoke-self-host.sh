#!/usr/bin/env bash
set -euo pipefail

# Creating the owner permanently locks setup. Only target the disposable CI stack.
if [[ ${GITHUB_ACTIONS:-} != true || ! ${COMPOSE_PROJECT_NAME:-} =~ ^shortlist-ci-[0-9]+-[0-9]+$ ]]; then
  echo 'This smoke test requires the isolated GitHub Actions Compose project.' >&2
  exit 1
fi

[[ $(docker compose port app 3000) == 127.0.0.1:3000 ]]
[[ $(docker compose exec -T app id -u) =~ ^[1-9][0-9]*$ ]]
[[ $(docker compose exec -T db psql -U shortlist -d shortlist -Atc \
  "SELECT rolsuper FROM pg_roles WHERE rolname = current_user") == f ]]
origin=http://127.0.0.1:3000
pdf=../apps/api/tests/fixtures/sample-valid.pdf
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

request() {
  local expected=$1 path=$2 status
  shift 2
  status=$(curl --silent --show-error --max-time 20 --output "$work/body" \
    --write-out '%{http_code}' "$@" "$origin$path")
  if [[ $status != "$expected" ]]; then
    echo "$path returned $status, expected $expected" >&2
    exit 1
  fi
}

echo 'Checking owner deep links, compiled assets and API routing'
request 200 /setup --header 'Accept: text/html'
asset=$(sed -n 's|.*src="\(/assets/[^"]*\.js\)".*|\1|p' "$work/body")
[[ -n $asset ]]
request 200 "$asset" --dump-header "$work/headers"
grep -iq '^content-type: .*javascript' "$work/headers"
request 404 /api/unknown --header 'Accept: text/html'
jq -e '.error.code == "NOT_FOUND"' "$work/body"

echo 'Creating the owner and uploading a PDF without external services'
printf '{"email":"owner@example.com","password":"%s"}' "$(openssl rand -hex 24)" |
  request 201 /api/auth/setup --header "Origin: $origin" --header 'Content-Type: application/json' \
    --data-binary @- --cookie-jar "$work/cookies"
jq -e '.llmConfigured == false' "$work/body"
request 201 /api/resumes --header "Origin: $origin" --cookie "$work/cookies" \
  --form 'label=Smoke test' --form "file=@$pdf;type=application/pdf"
resume_id=$(jq -er '.id' "$work/body")

echo 'Recreating both services and checking the session, database and private storage'
docker compose down
docker compose up --wait --wait-timeout 120
request 401 "/api/resumes/$resume_id/file"
request 200 "/api/resumes/$resume_id/file" --cookie "$work/cookies"
cmp "$pdf" "$work/body"

echo 'Checking the paired backup commands with the app stopped'
docker compose stop app
docker compose exec -T db pg_dump -U shortlist -Fc shortlist > "$work/db.dump"
docker compose exec -T db pg_restore --list < "$work/db.dump" > "$work/contents"
grep -q 'TABLE DATA public resumes ' "$work/contents"
docker compose run --rm -T --no-deps app tar -C /data -cf - resumes > "$work/resumes.tar"
tar -xOf "$work/resumes.tar" | cmp "$pdf" -
