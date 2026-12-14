#!/usr/bin/env bash
# Creates one control plane and two workers, one per AZ, in the private subnets: Ubuntu 24.04, IMDSv2 enforced, encrypted gp3 root disks.
set -euo pipefail
cd "$(dirname "$0")"
source ./00-env.sh
: "${PRIVATE_SUBNET_A:?}" "${PRIVATE_SUBNET_B:?}" "${PRIVATE_SUBNET_C:?}" "${SG_ID:?}"

# The nodes need the NAT gateway while they bootstrap
if [ "$(./21-nat.sh status)" = "No NAT gateway running" ]; then
  echo "No NAT gateway: run ./infra/21-nat.sh up first"; exit 1
fi

AMI_ID=$(aws ssm get-parameter \
  --name /aws/service/canonical/ubuntu/server/24.04/stable/current/amd64/hvm/ebs-gp3/ami-id \
  --query Parameter.Value --output text)

# Fill in the repository URL and branch in the user-data script
USER_DATA=$(mktemp)
sed -e "s|\${REPO_URL}|$REPO_URL|g" -e "s|\${REPO_REF}|$REPO_REF|g" ../cluster/user-data.sh > "$USER_DATA"

launch() {
  local name=$1 var=$2 subnet=$3 id
  id=$(aws ec2 run-instances --image-id "$AMI_ID" --instance-type "$INSTANCE_TYPE" \
    --subnet-id "$subnet" --security-group-ids "$SG_ID" \
    --iam-instance-profile Name="$PROJECT-node-profile" \
    --metadata-options HttpTokens=required,HttpPutResponseHopLimit=2,HttpEndpoint=enabled,InstanceMetadataTags=enabled \
    --block-device-mappings 'DeviceName=/dev/sda1,Ebs={VolumeSize=20,VolumeType=gp3,Encrypted=true,DeleteOnTermination=true}' \
    --user-data "file://$USER_DATA" \
    --tag-specifications "$(tags instance "$name")" \
    --query 'Instances[0].InstanceId' --output text)
  [ -n "$id" ] && [ "$id" != "None" ] || { echo "Launch of $name failed"; exit 1; }
  save "$var" "$id"
  echo "$name: $id"
}

launch k8s-control-plane CP_ID "$PRIVATE_SUBNET_A"
launch k8s-worker-1 W1_ID "$PRIVATE_SUBNET_B"
launch k8s-worker-2 W2_ID "$PRIVATE_SUBNET_C"
rm -f "$USER_DATA"

aws ec2 wait instance-running --instance-ids "$CP_ID" "$W1_ID" "$W2_ID"
echo "Instances running. Bootstrap takes about 5 minutes; check with:"
echo "  aws ssm start-session --target \"\$CP_ID\"   then   cloud-init status --wait"
