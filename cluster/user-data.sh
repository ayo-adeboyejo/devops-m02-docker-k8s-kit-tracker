#!/bin/bash
# EC2 user-data: bootstraps the node at first boot. Log: /var/log/cloud-init-output.log
set -euxo pipefail

IMDS=http://169.254.169.254/latest
TOKEN=$(curl -fsX PUT "$IMDS/api/token" -H "X-aws-ec2-metadata-token-ttl-seconds: 300")
NODE_NAME=$(curl -fs -H "X-aws-ec2-metadata-token: $TOKEN" "$IMDS/meta-data/tags/instance/Name")

# Wait for outbound access through the NAT gateway
for _ in $(seq 1 60); do curl -fsI https://github.com >/dev/null && break; sleep 5; done

git clone --depth 1 --branch "${REPO_REF}" "${REPO_URL}" /opt/kit-tracker
/opt/kit-tracker/cluster/node-bootstrap.sh "$NODE_NAME"
