#!/usr/bin/env bash
# Deploys Kit Tracker to the current kubectl context. Run from anywhere in the repo.
set -euo pipefail
cd "$(dirname "$0")/.."

: "${ACCOUNT_ID:?Set ACCOUNT_ID to the AWS account that owns the ECR repositories}"

kubectl apply -f k8s/00-namespace.yaml -f k8s/01-storageclass.yaml

# Database init scripts; create --dry-run | apply makes this safe to re-run
kubectl -n kit-tracker create configmap db-init --from-file=db/ --dry-run=client -o yaml | kubectl apply -f -

# Sync the database credentials from Secrets Manager
kubectl apply -f k8s/03-secretstore.yaml -f k8s/04-externalsecret.yaml
kubectl -n kit-tracker wait externalsecret/db-credentials --for=condition=Ready --timeout=120s

# Only ${ACCOUNT_ID} is substituted, so other $ signs in the manifests stay untouched
for f in k8s/02-config.yaml k8s/05-networkpolicies.yaml k8s/10-postgres.yaml k8s/20-api.yaml k8s/30-web.yaml k8s/40-hpa.yaml; do
  envsubst '${ACCOUNT_ID}' < "$f" | kubectl apply -f -
done

kubectl -n kit-tracker rollout status statefulset/postgres --timeout=300s
kubectl -n kit-tracker rollout status deployment/api --timeout=180s
kubectl -n kit-tracker rollout status deployment/web --timeout=180s
kubectl -n kit-tracker get pods,svc,pvc,externalsecret -o wide
