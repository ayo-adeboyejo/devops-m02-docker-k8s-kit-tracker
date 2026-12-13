#!/usr/bin/env bash
# Node role: Session Manager, read-only ECR pulls and EBS volume management.
cd "$(dirname "$0")"
source ./00-env.sh

# Create an iam role for the node
aws iam create-role --role-name "$PROJECT-node-role" \
  --assume-role-policy-document file://node-trust-policy.json \
  --tags Key=Project,Value="$PROJECT" >/dev/null

# Attach policies to the node
for p in AmazonSSMManagedInstanceCore AmazonEC2ContainerRegistryReadOnly service-role/AmazonEBSCSIDriverPolicy; do
  aws iam attach-role-policy --role-name "$PROJECT-node-role" --policy-arn "arn:aws:iam::aws:policy/$p"
done

aws iam create-instance-profile --instance-profile-name "$PROJECT-node-profile" >/dev/null
aws iam add-role-to-instance-profile --instance-profile-name "$PROJECT-node-profile" --role-name "$PROJECT-node-role"

sleep 15
echo "IAM role and instance profile ready"