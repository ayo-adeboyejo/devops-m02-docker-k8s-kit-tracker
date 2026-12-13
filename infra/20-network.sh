#!/usr/bin/env bash
# Creates a VPC with two public subnets (2a for the nodes and ALB, 2b for the ALB), internet gateway and routing.
set -euo pipefail
cd "$(dirname "$0")"
source ./00-env.sh


# Create VPC
VPC_ID=$(aws ec2 create-vpc --cidr-block "$VPC_CIDR" \
  --tag-specifications "$(tags vpc $PROJECT-vpc)" --query Vpc.VpcId --output text)
aws ec2 modify-vpc-attribute --vpc-id "$VPC_ID" --enable-dns-hostnames '{"Value":true}'
save VPC_ID "$VPC_ID"

# Create Subnet A
SUBNET_ID=$(aws ec2 create-subnet --vpc-id "$VPC_ID" --cidr-block "$SUBNET_A_CIDR" \
  --availability-zone "$AZ_A" --tag-specifications "$(tags subnet $PROJECT-public-a)" \
  --query Subnet.SubnetId --output text)
aws ec2 modify-subnet-attribute --subnet-id "$SUBNET_ID" --map-public-ip-on-launch
save SUBNET_ID "$SUBNET_ID"

# Create Subnet B
SUBNET_B_ID=$(aws ec2 create-subnet --vpc-id "$VPC_ID" --cidr-block "$SUBNET_B_CIDR" \
  --availability-zone "$AZ_B" --tag-specifications "$(tags subnet $PROJECT-public-b)" \
  --query Subnet.SubnetId --output text)
save SUBNET_B_ID "$SUBNET_B_ID"


# Create Internet Gateway
IGW_ID=$(aws ec2 create-internet-gateway --tag-specifications "$(tags internet-gateway $PROJECT-igw)" \
  --query InternetGateway.InternetGatewayId --output text)
aws ec2 attach-internet-gateway --internet-gateway-id "$IGW_ID" --vpc-id "$VPC_ID"
save IGW_ID "$IGW_ID"

# Create Route Table
RT_ID=$(aws ec2 create-route-table --vpc-id "$VPC_ID" --tag-specifications "$(tags route-table $PROJECT-public-rt)" \
  --query RouteTable.RouteTableId --output text)
aws ec2 create-route --route-table-id "$RT_ID" --destination-cidr-block 0.0.0.0/0 --gateway-id "$IGW_ID" >/dev/null
aws ec2 associate-route-table --route-table-id "$RT_ID" --subnet-id "$SUBNET_ID" >/dev/null
aws ec2 associate-route-table --route-table-id "$RT_ID" --subnet-id "$SUBNET_B_ID" >/dev/null
save RT_ID "$RT_ID"
echo "Network ready: $VPC_ID"