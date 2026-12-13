#!/usr/bin/env bash
# Deploys Kit Tracker to the current kubectl context. Run from anywhere in the repo.
set -euo pipefail
cd "$(dirname "$0")/.."

: "${ACCOUNT_ID:?Set ACCOUNT_ID to the AWS account that owns the ECR repositories}"
[ -f .env ] || { echo "Missing .env: cp .env.example .env and set real values"; exit 1; }

kubectl apply -f k8s/00-namespace.yaml -f k8s/01-storageclass.yaml

# create --dry-run | apply makes these steps safe to re-run
kubectl -n kit-tracker create secret generic db-credentials \
  --from-env-file=.env --dry-run=client -o yaml | kubectl apply -f -
kubectl -n kit-tracker create configmap db-init \
  --from-file=init.sql=db/init.sql --dry-run=client -o yaml | kubectl apply -f -

# Only ${ACCOUNT_ID} is substituted, so other $ signs in the manifests stay untouched
for f in k8s/02-config.yaml k8s/10-postgres.yaml k8s/20-api.yaml k8s/30-web.yaml k8s/40-hpa.yaml; do
  envsubst '${ACCOUNT_ID}' < "$f" | kubectl apply -f -
done

kubectl -n kit-tracker rollout status statefulset/postgres --timeout=300s
kubectl -n kit-tracker rollout status deployment/api --timeout=180s
kubectl -n kit-tracker rollout status deployment/web --timeout=180s
kubectl -n kit-tracker get pods,svc,pvc -o wide