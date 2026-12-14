#!/usr/bin/env bash
# Creates the database credentials secret in Secrets Manager.
set -euo pipefail
cd "$(dirname "$0")"
source ./00-env.sh

# Generate a 32-character alphanumeric password
random_password() {
  aws secretsmanager get-random-password --password-length 32 \
    --exclude-punctuation --require-each-included-type \
    --query RandomPassword --output text
}

SECRET_JSON=$(printf '{"POSTGRES_DB":"kittracker","POSTGRES_USER":"kittracker_admin","POSTGRES_PASSWORD":"%s","APP_DB_USER":"kittracker_app","APP_DB_PASSWORD":"%s"}' \
  "$(random_password)" "$(random_password)")

SECRET_ARN=$(aws secretsmanager create-secret --name "$SECRET_NAME" \
  --description "Kit Tracker database credentials" \
  --secret-string "$SECRET_JSON" \
  --tags Key=Project,Value="$PROJECT" \
  --query ARN --output text)
unset SECRET_JSON
save SECRET_ARN "$SECRET_ARN"
echo "Secret created: $SECRET_NAME"
