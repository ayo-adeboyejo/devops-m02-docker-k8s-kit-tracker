#!/usr/bin/env bash
# Creates a VPC with public and private subnets across three AZs, an internet gateway and route tables.
set -euo pipefail
cd "$(dirname "$0")"
source ./00-env.sh

# Create VPC
VPC_ID=$(aws ec2 create-vpc --cidr-block "$VPC_CIDR" \
  --tag-specifications "$(tags vpc "$PROJECT-vpc")" --query Vpc.VpcId --output text)
aws ec2 modify-vpc-attribute --vpc-id "$VPC_ID" --enable-dns-hostnames '{"Value":true}'
save VPC_ID "$VPC_ID"

# Create Internet Gateway
IGW_ID=$(aws ec2 create-internet-gateway --tag-specifications "$(tags internet-gateway "$PROJECT-igw")" \
  --query InternetGateway.InternetGatewayId --output text)
aws ec2 attach-internet-gateway --internet-gateway-id "$IGW_ID" --vpc-id "$VPC_ID"
save IGW_ID "$IGW_ID"

# Public route table
PUBLIC_RT_ID=$(aws ec2 create-route-table --vpc-id "$VPC_ID" \
  --tag-specifications "$(tags route-table "$PROJECT-public-rt")" --query RouteTable.RouteTableId --output text)
aws ec2 create-route --route-table-id "$PUBLIC_RT_ID" --destination-cidr-block 0.0.0.0/0 --gateway-id "$IGW_ID" >/dev/null
save PUBLIC_RT_ID "$PUBLIC_RT_ID"

# Private route table; its default route is added by 21-nat.sh
PRIVATE_RT_ID=$(aws ec2 create-route-table --vpc-id "$VPC_ID" \
  --tag-specifications "$(tags route-table "$PROJECT-private-rt")" --query RouteTable.RouteTableId --output text)
save PRIVATE_RT_ID "$PRIVATE_RT_ID"

# Create a public and a private subnet in each AZ
for i in 0 1 2; do
  s=${AZ_SUFFIXES[$i]}
  S=${s^^}

  pub=$(aws ec2 create-subnet --vpc-id "$VPC_ID" --cidr-block "${PUBLIC_CIDRS[$i]}" \
    --availability-zone "${AZS[$i]}" --tag-specifications "$(tags subnet "$PROJECT-public-$s")" \
    --query Subnet.SubnetId --output text)
  aws ec2 associate-route-table --route-table-id "$PUBLIC_RT_ID" --subnet-id "$pub" >/dev/null
  save "PUBLIC_SUBNET_$S" "$pub"

  priv=$(aws ec2 create-subnet --vpc-id "$VPC_ID" --cidr-block "${PRIVATE_CIDRS[$i]}" \
    --availability-zone "${AZS[$i]}" --tag-specifications "$(tags subnet "$PROJECT-private-$s")" \
    --query Subnet.SubnetId --output text)
  aws ec2 associate-route-table --route-table-id "$PRIVATE_RT_ID" --subnet-id "$priv" >/dev/null
  save "PRIVATE_SUBNET_$S" "$priv"
done

echo "Network ready: $VPC_ID (3 public and 3 private subnets)"
