#!/usr/bin/env bash
# Approves pending kubelet serving-certificate requests
set -euo pipefail
pending=$(kubectl get csr -o jsonpath='{range .items[?(@.spec.signerName=="kubernetes.io/kubelet-serving")]}{.metadata.name}{" "}{.spec.username}{" "}{.status.certificate}{"\n"}{end}' \
  | awk '$2 ~ /^system:node:/ && NF == 2 {print $1}')
if [ -z "$pending" ]; then echo "No pending kubelet serving CSRs"; exit 0; fi
echo "$pending" | xargs kubectl certificate approve