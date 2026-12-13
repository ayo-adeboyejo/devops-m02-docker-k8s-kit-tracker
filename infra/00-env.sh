#!/usr/bin/env bash
# Shared settings/env variables, sourced by the other infra scripts.
export AWS_REGION=eu-west-2
export PROJECT=kit-tracker
export AZ_A=eu-west-2a
export AZ_B=eu-west-2b
export VPC_CIDR=10.0.0.0/16
export SUBNET_A_CIDR=10.0.1.0/24
export SUBNET_B_CIDR=10.0.2.0/24
export INSTANCE_TYPE=c7i-flex.large
export IDS_FILE="$HOME/.kit-tracker-ids"

touch "$IDS_FILE"
source "$IDS_FILE"

save() { echo "export $1=$2" >> "$IDS_FILE"; export "$1=$2"; }
tags() { echo "ResourceType=$1,Tags=[{Key=Name,Value=$2},{Key=Project,Value=$PROJECT}]"; }