#!/usr/bin/env bash
# Creates or deletes the regional NAT gateway for the private subnets.
# Usage: ./infra/21-nat.sh up | down | status
set -euo pipefail
cd "$(dirname "$0")"
source ./00-env.sh
NAT_NAME="$PROJECT-nat"

nat_id() {
  aws ec2 describe-nat-gateways \
    --filter "Name=tag:Name,Values=$NAT_NAME" "Name=state,Values=pending,available" \
    --query 'NatGateways[0].NatGatewayId' --output text
}

case "${1:-}" in
  up)
    : "${VPC_ID:?Run 20-network.sh first}" "${PRIVATE_RT_ID:?}"
    NAT_ID=$(nat_id)
    if [ "$NAT_ID" = "None" ]; then
      # Regional mode: one gateway across all AZs, Elastic IPs managed by AWS
      NAT_ID=$(aws ec2 create-nat-gateway --vpc-id "$VPC_ID" --availability-mode regional \
        --tag-specifications "$(tags natgateway "$NAT_NAME")" --query NatGateway.NatGatewayId --output text)
    fi
    echo "Waiting for $NAT_ID to become available..."
    aws ec2 wait nat-gateway-available --nat-gateway-ids "$NAT_ID"

    # Point the private route table at the NAT gateway
    aws ec2 replace-route --route-table-id "$PRIVATE_RT_ID" --destination-cidr-block 0.0.0.0/0 --nat-gateway-id "$NAT_ID" 2>/dev/null \
      || aws ec2 create-route --route-table-id "$PRIVATE_RT_ID" --destination-cidr-block 0.0.0.0/0 --nat-gateway-id "$NAT_ID" >/dev/null
    echo "NAT gateway $NAT_ID is routing the private subnets"
    ;;
  down)
    NAT_ID=$(nat_id)
    if [ "$NAT_ID" != "None" ]; then
      aws ec2 delete-nat-gateway --nat-gateway-id "$NAT_ID" >/dev/null
      echo "Waiting for $NAT_ID to be deleted..."
      aws ec2 wait nat-gateway-deleted --nat-gateway-ids "$NAT_ID"
    fi
    if [ -n "${PRIVATE_RT_ID:-}" ]; then
      aws ec2 delete-route --route-table-id "$PRIVATE_RT_ID" --destination-cidr-block 0.0.0.0/0 2>/dev/null || true
    fi
    echo "NAT gateway removed"

    # Unassociated Elastic IPs are billed
    aws ec2 describe-addresses --query 'Addresses[?AssociationId==null].[AllocationId,PublicIp]' --output text \
      | while read -r alloc ip; do echo "Warning: unassociated Elastic IP $ip ($alloc)"; done
    ;;
  status)
    NAT_ID=$(nat_id)
    if [ "$NAT_ID" = "None" ]; then echo "No NAT gateway running"; else echo "NAT gateway: $NAT_ID"; fi
    ;;
  *)
    echo "Usage: $0 up | down | status"; exit 1
    ;;
esac
