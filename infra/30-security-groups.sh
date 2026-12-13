#!/usr/bin/env bash
# Node group: Kubernetes ports open only between nodes. ALB group: HTTP from one IP. NodePort reachable only from the ALB.

set -euo pipefail
cd "$(dirname "$0")"
source ./00-env.sh
: "${VPC_ID:?Run 20-network.sh first}"
: "${MY_IP:?Set MY_IP to the public IP allowed to reach the ALB}"

SG_ID=$(aws ec2 create-security-group --group-name "$PROJECT-nodes" \
  --description "Kubernetes nodes for $PROJECT" --vpc-id "$VPC_ID" \
  --tag-specifications "$(tags security-group $PROJECT-nodes)" --query GroupId --output text)
save SG_ID "$SG_ID"

for rule in "tcp 6443" "tcp 10250" "udp 4789" "tcp 5473"; do
  set -- $rule
  aws ec2 authorize-security-group-ingress --group-id "$SG_ID" --protocol "$1" --port "$2" --source-group "$SG_ID" >/dev/null
done

ALB_SG_ID=$(aws ec2 create-security-group --group-name "$PROJECT-alb" \
  --description "ALB for $PROJECT" --vpc-id "$VPC_ID" \
  --tag-specifications "$(tags security-group $PROJECT-alb)" --query GroupId --output text)
save ALB_SG_ID "$ALB_SG_ID"

aws ec2 authorize-security-group-ingress --group-id "$ALB_SG_ID" --protocol tcp --port 80 --cidr "$MY_IP/32" >/dev/null
aws ec2 authorize-security-group-ingress --group-id "$SG_ID" --protocol tcp --port 30080 --source-group "$ALB_SG_ID" >/dev/null
echo "Security groups ready: nodes $SG_ID, alb $ALB_SG_ID"