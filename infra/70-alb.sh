#!/usr/bin/env bash
# Creates or deletes the ALB in front of the workers' NodePort.
# Usage: ./infra/70-alb.sh up | down | status
set -euo pipefail
cd "$(dirname "$0")"
source ./00-env.sh
ALB_NAME="$PROJECT-alb"

alb_arn() {
  aws elbv2 describe-load-balancers --names "$ALB_NAME" \
    --query 'LoadBalancers[0].LoadBalancerArn' --output text 2>/dev/null || true
}

case "${1:-}" in
  up)
    : "${PUBLIC_SUBNET_A:?}" "${PUBLIC_SUBNET_B:?}" "${PUBLIC_SUBNET_C:?}" "${ALB_SG_ID:?}" "${TG_ARN:?}"
    ALB_ARN=$(aws elbv2 create-load-balancer --name "$ALB_NAME" --type application \
      --scheme internet-facing --subnets "$PUBLIC_SUBNET_A" "$PUBLIC_SUBNET_B" "$PUBLIC_SUBNET_C" \
      --security-groups "$ALB_SG_ID" --tags Key=Project,Value="$PROJECT" \
      --query 'LoadBalancers[0].LoadBalancerArn' --output text)
    aws elbv2 create-listener --load-balancer-arn "$ALB_ARN" --protocol HTTP --port 80 \
      --default-actions Type=forward,TargetGroupArn="$TG_ARN" >/dev/null
    echo "Waiting for the ALB to become active..."
    aws elbv2 wait load-balancer-available --load-balancer-arns "$ALB_ARN"
    ./70-alb.sh status
    ;;
  down)
    ALB_ARN=$(alb_arn)
    if [ -z "$ALB_ARN" ] || [ "$ALB_ARN" = "None" ]; then echo "No ALB to delete"; exit 0; fi
    aws elbv2 delete-load-balancer --load-balancer-arn "$ALB_ARN"
    aws elbv2 wait load-balancers-deleted --load-balancer-arns "$ALB_ARN"
    echo "ALB deleted"
    ;;
  status)
    ALB_ARN=$(alb_arn)
    if [ -z "$ALB_ARN" ] || [ "$ALB_ARN" = "None" ]; then echo "No ALB running"; exit 0; fi
    aws elbv2 describe-target-health --target-group-arn "$TG_ARN" \
      --query 'TargetHealthDescriptions[].[Target.Id,TargetHealth.State,TargetHealth.Reason]' --output table
    echo "URL: http://$(aws elbv2 describe-load-balancers --load-balancer-arns "$ALB_ARN" \
      --query 'LoadBalancers[0].DNSName' --output text)"
    ;;
  *)
    echo "Usage: $0 up | down | status"; exit 1
    ;;
esac