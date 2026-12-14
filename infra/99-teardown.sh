#!/usr/bin/env bash
# Deletes everything tagged Project=kit-tracker, in reverse order of creation. ECR is kept unless --include-ecr is given.
# Usage: ./infra/99-teardown.sh [--include-ecr]
set -uo pipefail
cd "$(dirname "$0")" || exit 1
source ./00-env.sh

INCLUDE_ECR=false
[ "${1:-}" = "--include-ecr" ] && INCLUDE_ECR=true

echo "This permanently deletes the $PROJECT environment in $AWS_REGION$($INCLUDE_ECR && echo ', including ECR images')."
read -r -p "Type the project name ($PROJECT) to continue: " answer
[ "$answer" = "$PROJECT" ] || { echo "Cancelled"; exit 1; }

step() { echo; echo "== $*"; }
by_tag() { echo "Name=tag:Project,Values=$PROJECT"; }

# Retry for up to 5 minutes
retry() {
  for _ in $(seq 1 30); do "$@" 2>/dev/null && return 0; sleep 10; done
  echo "Gave up: $*"; return 1
}

step "1. Load balancer"
./70-alb.sh down

step "2. Target group"
TG=$(aws elbv2 describe-target-groups --names "$PROJECT-web" --query 'TargetGroups[0].TargetGroupArn' --output text 2>/dev/null || echo None)
[ "$TG" != "None" ] && aws elbv2 delete-target-group --target-group-arn "$TG" && echo "Deleted $TG"

step "3. Instances"
IDS=$(aws ec2 describe-instances --filters "$(by_tag)" "Name=instance-state-name,Values=pending,running,stopping,stopped" \
  --query 'Reservations[].Instances[].InstanceId' --output text)
if [ -n "$IDS" ]; then
  aws ec2 terminate-instances --instance-ids $IDS >/dev/null
  echo "Terminating $IDS..."
  aws ec2 wait instance-terminated --instance-ids $IDS
fi

step "4. Leftover EBS volumes created by the CSI driver"
VOLS=$(aws ec2 describe-volumes --filters "Name=tag:ebs.csi.aws.com/cluster,Values=true" "Name=status,Values=available" \
  --query 'Volumes[].VolumeId' --output text)
for v in $VOLS; do aws ec2 delete-volume --volume-id "$v" && echo "Deleted $v"; done

step "5. NAT gateway and Elastic IP"
./21-nat.sh down

step "6. Database secret"
aws secretsmanager delete-secret --secret-id "$SECRET_NAME" --force-delete-without-recovery >/dev/null 2>&1 \
  && echo "Deleted $SECRET_NAME" || echo "No secret"

step "7. IAM role and instance profile"
ROLE="$PROJECT-node-role"; PROFILE="$PROJECT-node-profile"
aws iam remove-role-from-instance-profile --instance-profile-name "$PROFILE" --role-name "$ROLE" 2>/dev/null
aws iam delete-instance-profile --instance-profile-name "$PROFILE" 2>/dev/null
for arn in $(aws iam list-attached-role-policies --role-name "$ROLE" --query 'AttachedPolicies[].PolicyArn' --output text 2>/dev/null); do
  aws iam detach-role-policy --role-name "$ROLE" --policy-arn "$arn"
done
for p in $(aws iam list-role-policies --role-name "$ROLE" --query 'PolicyNames' --output text 2>/dev/null); do
  aws iam delete-role-policy --role-name "$ROLE" --policy-name "$p"
done
aws iam delete-role --role-name "$ROLE" 2>/dev/null && echo "Deleted $ROLE" || echo "No role"

step "8. VPC and everything in it"
VPCS=$(aws ec2 describe-vpcs --filters "$(by_tag)" --query 'Vpcs[].VpcId' --output text)
for VPC in $VPCS; do
  SGS=$(aws ec2 describe-security-groups --filters "Name=vpc-id,Values=$VPC" \
    --query 'SecurityGroups[?GroupName!=`default`].GroupId' --output text)
  # Remove rules so the groups can be deleted in any order
  for sg in $SGS; do
    perms=$(aws ec2 describe-security-groups --group-ids "$sg" --query 'SecurityGroups[0].IpPermissions' --output json)
    [ "$perms" != "[]" ] && aws ec2 revoke-security-group-ingress --group-id "$sg" --ip-permissions "$perms" >/dev/null
  done
  for sg in $SGS; do retry aws ec2 delete-security-group --group-id "$sg" && echo "Deleted $sg"; done

  for sn in $(aws ec2 describe-subnets --filters "Name=vpc-id,Values=$VPC" --query 'Subnets[].SubnetId' --output text); do
    retry aws ec2 delete-subnet --subnet-id "$sn" && echo "Deleted $sn"
  done
  for rt in $(aws ec2 describe-route-tables --filters "Name=vpc-id,Values=$VPC" \
      --query 'RouteTables[?!(Associations[?Main])].RouteTableId' --output text); do
    aws ec2 delete-route-table --route-table-id "$rt" && echo "Deleted $rt"
  done
  for igw in $(aws ec2 describe-internet-gateways --filters "Name=attachment.vpc-id,Values=$VPC" \
      --query 'InternetGateways[].InternetGatewayId' --output text); do
    aws ec2 detach-internet-gateway --internet-gateway-id "$igw" --vpc-id "$VPC"
    aws ec2 delete-internet-gateway --internet-gateway-id "$igw" && echo "Deleted $igw"
  done
  retry aws ec2 delete-vpc --vpc-id "$VPC" && echo "Deleted $VPC"
done

if $INCLUDE_ECR; then
  step "9. ECR repositories"
  for repo in api web; do
    aws ecr delete-repository --repository-name "$PROJECT/$repo" --force >/dev/null 2>&1 && echo "Deleted $PROJECT/$repo"
  done
fi

step "Saved resource IDs"
mv "$IDS_FILE" "$IDS_FILE.$(date +%Y%m%d-%H%M%S).bak" && echo "Archived $IDS_FILE"
echo; echo "Teardown complete. Check the console for anything not tagged Project=$PROJECT."
