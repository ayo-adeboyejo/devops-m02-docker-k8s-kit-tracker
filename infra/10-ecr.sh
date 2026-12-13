#!/usr/bin/env bash
# Creates private, immutable ECR repositories with scan on push, encryption and a lifecycle policy.
set -euo pipefail
cd "$(dirname "$0")"
source ./00-env.sh

for repo in api web; do
  aws ecr create-repository --repository-name "$PROJECT/$repo" \
    --image-tag-mutability IMMUTABLE \
    --image-scanning-configuration scanOnPush=true \
    --encryption-configuration encryptionType=AES256 \
    --tags Key=Project,Value="$PROJECT" >/dev/null
  aws ecr put-lifecycle-policy --repository-name "$PROJECT/$repo" \
    --lifecycle-policy-text file://ecr-lifecycle.json >/dev/null
  echo "Created $PROJECT/$repo"
done