#!/usr/bin/env bash
# Prepares an Ubuntu 24.04 node for kubeadm: kernel settings, containerd, Kubernetes packages, ECR credential provider.
# Usage: sudo ./node-bootstrap.sh <hostname>
set -euo pipefail
NODE_NAME=${1:?Usage: $0 <hostname>}
[ "$(id -u)" -eq 0 ] || { echo "Run as root: sudo $0 $NODE_NAME"; exit 1; }

export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a
K8S_MINOR=v1.36
ECR_PROVIDER_URL=https://artifacts.k8s.io/binaries/cloud-provider-aws/v1.31.0/linux/amd64/ecr-credential-provider-linux-amd64

hostnamectl set-hostname "$NODE_NAME"

swapoff -a
sed -i '/\sswap\s/ s/^/#/' /etc/fstab

cat > /etc/modules-load.d/k8s.conf <<EOF
overlay
br_netfilter
EOF
modprobe overlay
modprobe br_netfilter

cat > /etc/sysctl.d/k8s.conf <<EOF
net.bridge.bridge-nf-call-iptables  = 1
net.bridge.bridge-nf-call-ip6tables = 1
net.ipv4.ip_forward                 = 1
EOF
sysctl --system >/dev/null

apt-get update
apt-get install -y containerd apt-transport-https ca-certificates curl gpg
mkdir -p /etc/containerd
containerd config default > /etc/containerd/config.toml
sed -i 's/SystemdCgroup = false/SystemdCgroup = true/' /etc/containerd/config.toml
systemctl restart containerd
systemctl enable containerd

mkdir -p -m 755 /etc/apt/keyrings
curl -fsSL "https://pkgs.k8s.io/core:/stable:/$K8S_MINOR/deb/Release.key" | gpg --dearmor --yes -o /etc/apt/keyrings/kubernetes-apt-keyring.gpg
echo "deb [signed-by=/etc/apt/keyrings/kubernetes-apt-keyring.gpg] https://pkgs.k8s.io/core:/stable:/$K8S_MINOR/deb/ /" > /etc/apt/sources.list.d/kubernetes.list
apt-get update
apt-get install -y kubelet kubeadm kubectl cri-tools
apt-mark hold kubelet kubeadm kubectl
crictl config --set runtime-endpoint=unix:///run/containerd/containerd.sock

# The kubelet needs this plugin to turn the node's IAM role into ECR pull credentials.
# v1.31.0: no binary is published for v1.36
mkdir -p /opt/ecr/bin /etc/kubelet-credential-provider
curl -fL -o /tmp/ecr-credential-provider "$ECR_PROVIDER_URL"
if curl -fsL "$ECR_PROVIDER_URL.sha256" -o /tmp/ecr.sha256; then
  echo "$(cat /tmp/ecr.sha256)  /tmp/ecr-credential-provider" | sha256sum -c -
fi
file /tmp/ecr-credential-provider | grep -q 'ELF 64-bit'
install -m 0755 /tmp/ecr-credential-provider /opt/ecr/bin/ecr-credential-provider

cat > /etc/kubelet-credential-provider/config.yaml <<EOF
apiVersion: kubelet.config.k8s.io/v1
kind: CredentialProviderConfig
providers:
  - name: ecr-credential-provider
    matchImages:
      - "*.dkr.ecr.*.amazonaws.com"
    defaultCacheDuration: "12h"
    apiVersion: credentialprovider.kubelet.k8s.io/v1
    args:
      - get-credentials
EOF
echo 'KUBELET_EXTRA_ARGS="--image-credential-provider-config=/etc/kubelet-credential-provider/config.yaml --image-credential-provider-bin-dir=/opt/ecr/bin"' > /etc/default/kubelet
systemctl enable kubelet

echo "Node $NODE_NAME ready for kubeadm: $(kubeadm version -o short), $(containerd --version | awk '{print $3}')"
touch /var/lib/kit-tracker-node-ready
