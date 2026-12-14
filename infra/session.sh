#!/usr/bin/env bash
# Starts or stops a working session: NAT gateway, nodes and ALB.
# Usage: ./infra/session.sh up | down
set -euo pipefail
cd "$(dirname "$0")"
source ./00-env.sh
: "${CP_ID:?}" "${W1_ID:?}" "${W2_ID:?}"
NODES=("$CP_ID" "$W1_ID" "$W2_ID")

case "${1:-}" in
  up)
    ./21-nat.sh up
    aws ec2 start-instances --instance-ids "${NODES[@]}" >/dev/null
    aws ec2 wait instance-running --instance-ids "${NODES[@]}"
    echo "Nodes running. Waiting 3 minutes for Kubernetes and the app to come back before creating the ALB..."
    sleep 180
    ./70-alb.sh up
    ;;
  down)
    ./70-alb.sh down
    aws ec2 stop-instances --instance-ids "${NODES[@]}" >/dev/null
    aws ec2 wait instance-stopped --instance-ids "${NODES[@]}"
    echo "Nodes stopped"
    ./21-nat.sh down
    ;;
  *)
    echo "Usage: $0 up | down"; exit 1
    ;;
esac
