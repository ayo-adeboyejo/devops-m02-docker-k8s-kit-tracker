#!/usr/bin/env bash
# Creates the cluster and installs its add-ons: Calico, EBS CSI driver, storage class, metrics-server and External Secrets Operator.
# Run as the normal user from the repo root: ./cluster/control-plane-init.sh
set -euo pipefail
cd "$(dirname "$0")/.."
CALICO_VERSION=v3.32.0
EBS_CSI_REF=release-1.63
ESO_CHART_VERSION=2.14.0

[ -f /var/lib/kit-tracker-node-ready ] || { echo "Node not bootstrapped yet: wait for 'cloud-init status --wait'"; exit 1; }

IMDS=http://169.254.169.254/latest
IMDS_TOKEN=$(curl -fsX PUT "$IMDS/api/token" -H "X-aws-ec2-metadata-token-ttl-seconds: 60")
PRIVATE_IP=$(curl -fs -H "X-aws-ec2-metadata-token: $IMDS_TOKEN" "$IMDS/meta-data/local-ipv4")

# Encryption config for Secrets in etcd (created once)
ENC_DIR=/etc/kubernetes/enc
if ! sudo test -f "$ENC_DIR/encryption-config.yaml"; then
  sudo mkdir -p -m 700 "$ENC_DIR"
  sudo tee "$ENC_DIR/encryption-config.yaml" >/dev/null <<EOF2
apiVersion: apiserver.config.k8s.io/v1
kind: EncryptionConfiguration
resources:
  - resources: ["secrets"]
    providers:
      - secretbox:
          keys:
            - name: key1
              secret: $(head -c 32 /dev/urandom | base64)
      - identity: {}
EOF2
  sudo chmod 600 "$ENC_DIR/encryption-config.yaml"
fi

cat > /tmp/kubeadm-config.yaml <<EOF2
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
apiServer:
  extraArgs:
    - name: encryption-provider-config
      value: $ENC_DIR/encryption-config.yaml
  extraVolumes:
    - name: encryption-config
      hostPath: $ENC_DIR
      mountPath: $ENC_DIR
      readOnly: true
      pathType: DirectoryOrCreate
---
apiVersion: kubelet.config.k8s.io/v1beta1
kind: KubeletConfiguration
cgroupDriver: systemd
# Kubelets request CA-signed serving certificates, so metrics-server can verify them
serverTLSBootstrap: true
EOF2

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

# External Secrets Operator; its pods start once the workers join
command -v helm >/dev/null || sudo snap install helm --classic
helm repo add external-secrets https://charts.external-secrets.io >/dev/null
helm repo update external-secrets >/dev/null
helm upgrade --install external-secrets external-secrets/external-secrets \
  --namespace external-secrets --create-namespace --version "$ESO_CHART_VERSION"

echo
echo "Control plane ready. On each worker, run this join command with sudo:"
kubeadm token create --print-join-command
echo
echo "Then, back here: ./cluster/approve-kubelet-csrs.sh"
