#!/usr/bin/env bash
# Target group for the ALB: the workers' NodePort, health-checked on Nginx's own endpoint.
set -euo pipefail
cd "$(dirname "$0")"
source ./00-env.sh
: "${VPC_ID:?}" "${W1_ID:?}" "${W2_ID:?}"

TG_ARN=$(aws elbv2 create-target-group --name "$PROJECT-web" \
  --protocol HTTP --port 30080 --vpc-id "$VPC_ID" --target-type instance \
  --health-check-path /nginx-health --health-check-interval-seconds 10 \
  --healthy-threshold-count 2 --unhealthy-threshold-count 2 --matcher HttpCode=200 \
  --tags Key=Project,Value="$PROJECT" \
  --query 'TargetGroups[0].TargetGroupArn' --output text)

# Register the worker nodes as the targets
aws elbv2 register-targets --target-group-arn "$TG_ARN" --targets Id="$W1_ID" Id="$W2_ID"
save TG_ARN "$TG_ARN"
echo "Target group ready"