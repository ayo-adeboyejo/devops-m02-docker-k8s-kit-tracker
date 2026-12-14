#!/usr/bin/env bash
# Shared settings, sourced by the other infra scripts.
export AWS_REGION=eu-west-2
export AWS_DEFAULT_REGION=$AWS_REGION
export PROJECT=kit-tracker

# Availability Zones and subnet ranges
AZS=(eu-west-2a eu-west-2b eu-west-2c)
AZ_SUFFIXES=(a b c)
export VPC_CIDR=10.0.0.0/16
PUBLIC_CIDRS=(10.0.0.0/24 10.0.1.0/24 10.0.2.0/24)
PRIVATE_CIDRS=(10.0.10.0/24 10.0.11.0/24 10.0.12.0/24)

export INSTANCE_TYPE=c7i-flex.large
export SECRET_NAME="$PROJECT/db"

# Repository cloned by the nodes at first boot
export REPO_URL=https://github.com/ayo-adeboyejo/devops-m02-docker-k8s-kit-tracker.git
export REPO_REF=main

export IDS_FILE="$HOME/.kit-tracker-ids"
touch "$IDS_FILE"
source "$IDS_FILE"

# Save a resource ID, replacing any earlier value
save() {
  sed -i "/^export $1=/d" "$IDS_FILE"
  echo "export $1=$2" >> "$IDS_FILE"
  export "$1=$2"
}
tags() { echo "ResourceType=$1,Tags=[{Key=Name,Value=$2},{Key=Project,Value=$PROJECT}]"; }
