#!/usr/bin/env bash
# Creates or deletes the NAT gateway for the private subnets.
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
eip_alloc() {
  aws ec2 describe-addresses --filters "Name=tag:Name,Values=$NAT_NAME-eip" \
    --query 'Addresses[0].AllocationId' --output text
}

case "${1:-}" in
  up)
    : "${PUBLIC_SUBNET_A:?Run 20-network.sh first}" "${PRIVATE_RT_ID:?}"
    NAT_ID=$(nat_id)
    if [ "$NAT_ID" = "None" ]; then
      # Reuse an existing Elastic IP if there is one
      ALLOC_ID=$(eip_alloc)
      if [ "$ALLOC_ID" = "None" ]; then
        ALLOC_ID=$(aws ec2 allocate-address --domain vpc \
          --tag-specifications "$(tags elastic-ip "$NAT_NAME-eip")" --query AllocationId --output text)
      fi
      NAT_ID=$(aws ec2 create-nat-gateway --subnet-id "$PUBLIC_SUBNET_A" --allocation-id "$ALLOC_ID" \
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
    ALLOC_ID=$(eip_alloc)
    if [ "$ALLOC_ID" != "None" ]; then
      aws ec2 release-address --allocation-id "$ALLOC_ID"
    fi
    echo "NAT gateway and Elastic IP removed"
    ;;
  status)
    NAT_ID=$(nat_id)
    if [ "$NAT_ID" = "None" ]; then echo "No NAT gateway running"; else echo "NAT gateway: $NAT_ID"; fi
    ;;
  *)
    echo "Usage: $0 up | down | status"; exit 1
    ;;
esac
