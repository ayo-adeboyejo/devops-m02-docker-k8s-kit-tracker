#!/usr/bin/env bash
# Creates one control plane and two workers: latest Ubuntu 24.04, IMDSv2 enforced, encrypted gp3 root disks.
set -euo pipefail
cd "$(dirname "$0")"
source ./00-env.sh
: "${SUBNET_ID:?}" "${SG_ID:?}"


AMI_ID=$(aws ssm get-parameter \
  --name /aws/service/canonical/ubuntu/server/24.04/stable/current/amd64/hvm/ebs-gp3/ami-id \
  --query Parameter.Value --output text)

launch() {
  local name=$1 var=$2 id
  id=$(aws ec2 run-instances --image-id "$AMI_ID" --instance-type "$INSTANCE_TYPE" \
    --subnet-id "$SUBNET_ID" --security-group-ids "$SG_ID" \
    --iam-instance-profile Name="$PROJECT-node-profile" \
    --metadata-options HttpTokens=required,HttpPutResponseHopLimit=2,HttpEndpoint=enabled \
    --block-device-mappings 'DeviceName=/dev/sda1,Ebs={VolumeSize=20,VolumeType=gp3,Encrypted=true,DeleteOnTermination=true}' \
    --tag-specifications "$(tags instance "$name")" \
    --query 'Instances[0].InstanceId' --output text)
  [ -n "$id" ] && [ "$id" != "None" ] || { echo "Launch of $name failed"; exit 1; }
  save "$var" "$id"
  echo "$name: $id"
}

launch k8s-control-plane CP_ID
launch k8s-worker-1 W1_ID
launch k8s-worker-2 W2_ID

aws ec2 wait instance-running --instance-ids "$CP_ID" "$W1_ID" "$W2_ID"
echo "Instances running. Allow a few minutes for them to show as Online in Session Manager."