#!/usr/bin/env bash
# Creates the cluster and installs its add-ons: Calico (VXLAN), EBS CSI driver, storage class and metrics-server.
# Run as the normal user from the repo root: ./cluster/control-plane-init.sh
set -euo pipefail
cd "$(dirname "$0")/.."
CALICO_VERSION=v3.32.0
EBS_CSI_REF=release-1.63

IMDS_TOKEN=$(curl -fsX PUT http://169.254.169.254/latest/api/token -H "X-aws-ec2-metadata-token-ttl-seconds: 60")
PRIVATE_IP=$(curl -fs -H "X-aws-ec2-metadata-token: $IMDS_TOKEN" http://169.254.169.254/latest/meta-data/local-ipv4)

cat > /tmp/kubeadm-config.yaml <<EOF
apiVersion: kubeadm.k8s.io/v1beta4
kind: InitConfiguration
localAPIEndpoint:
  advertiseAddress: $PRIVATE_IP
nodeRegistration:
  name: $(hostname)
---
apiVersion: kubeadm.k8s.io/v1beta4
kind: ClusterConfiguration
networking:
  podSubnet: 192.168.0.0/16
  serviceSubnet: 10.96.0.0/12
---
apiVersion: kubelet.config.k8s.io/v1beta1
kind: KubeletConfiguration
cgroupDriver: systemd
# Kubelets request CA-signed serving certificates, so metrics-server can verify them
serverTLSBootstrap: true
EOF

sudo kubeadm init --config /tmp/kubeadm-config.yaml

mkdir -p "$HOME/.kube"
sudo cp /etc/kubernetes/admin.conf "$HOME/.kube/config"
sudo chown "$(id -u):$(id -g)" "$HOME/.kube/config"

kubectl create -f "https://raw.githubusercontent.com/projectcalico/calico/$CALICO_VERSION/manifests/operator-crds.yaml"
kubectl create -f "https://raw.githubusercontent.com/projectcalico/calico/$CALICO_VERSION/manifests/tigera-operator.yaml"
kubectl create -f cluster/calico-installation.yaml

kubectl apply -k "github.com/kubernetes-sigs/aws-ebs-csi-driver/deploy/kubernetes/overlays/stable/?ref=$EBS_CSI_REF"
kubectl apply -f k8s/01-storageclass.yaml

kubectl apply -f https://github.com/kubernetes-sigs/metrics-server/releases/latest/download/components.yaml

./cluster/approve-kubelet-csrs.sh

echo
echo "Control plane ready. Run this on each worker after node-bootstrap.sh:"
kubeadm token create --print-join-command
echo "Then run ./cluster/approve-kubelet-csrs.sh again here."