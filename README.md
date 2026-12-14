# Kit Tracker: Containerised Three-Tier App on Self-Managed Kubernetes (AWS)

![AWS](https://img.shields.io/badge/AWS-232F3E?style=for-the-badge&logo=amazonwebservices&logoColor=white)
![Kubernetes](https://img.shields.io/badge/Kubernetes-326CE5?style=for-the-badge&logo=kubernetes&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-2496ED?style=for-the-badge&logo=docker&logoColor=white)
![Trivy](https://img.shields.io/badge/Trivy-1904DA?style=for-the-badge&logo=aquasecurity&logoColor=white)
![Python](https://img.shields.io/badge/Python-3776AB?style=for-the-badge&logo=python&logoColor=white)
![Flask](https://img.shields.io/badge/Flask-000000?style=for-the-badge&logo=flask&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?style=for-the-badge&logo=postgresql&logoColor=white)
![Nginx](https://img.shields.io/badge/Nginx-009639?style=for-the-badge&logo=nginx&logoColor=white)
![License: MIT](https://img.shields.io/badge/License-MIT-yellow?style=for-the-badge)

Kit Tracker is a three-tier web application (Nginx, Flask API, PostgreSQL) built to help media production teams track shared equipment. The application itself is deliberately simple; this project focuses on designing, securing, and operating the underlying cloud-native platform on AWS from the ground up.

Rather than relying on a managed Kubernetes service like EKS, I bootstrapped the cluster with **kubeadm** on AWS EC2 across three Availability Zones to get hands-on with the layers managed services normally abstract away: node bootstrapping, `containerd`, Calico VXLAN networking, IAM-backed image pulls, CSI storage, and TLS-verified metrics.

### Key Highlights

- **Hardened & Slim Containers:** Multi-stage builds cut the API image from **1.68 GB to 247 MB (-85%)** and reduced Trivy HIGH/CRITICAL findings from **493 to 56 (0 criticals, 0 in Python packages)**; the web image dropped from **33 to 0**.
- **Defence-in-Depth:** Private-subnet nodes with no public IPs, AWS SSM Session Manager (no SSH), IMDSv2, default-deny Calico NetworkPolicies, `restricted` Pod Security Admission, and `etcd` encryption at rest.
- **Zero Secrets in Git:** Credentials are generated in AWS Secrets Manager and synced into Kubernetes via the External Secrets Operator using least-privilege IAM roles.
- **Cost-Controlled Operations:** Hourly billed resources (ALB and regional NAT gateway) are spun up and torn down per session via `infra/session.sh`, leaving only minimal storage costs when idle.

### Demo Walkthrough

> [**Watch the 2-Minute Platform Demo**](#) *(replace `#` with your YouTube/Loom link — or drag and drop an `.mp4` directly into the GitHub editor to embed it inline)*

## Table of Contents

- [Platform Capabilities](#platform-capabilities)
- [Architecture](#architecture)
- [Tech Stack](#tech-stack)
- [Repository Structure](#repository-structure)
- [Container Strategy & Image Security](#container-strategy--image-security)
- [Setup & Deployment Runbooks](#setup--deployment-runbooks)
- [Configuration and Secrets](#configuration-and-secrets)
- [Security Controls](#security-controls)
- [Autoscaling](#autoscaling)
- [Verification](#verification)
- [Production Gaps](#production-gaps)
- [Learnings and Challenges](#learnings-and-challenges)
- [Cost Control and Teardown](#cost-control-and-teardown)
- [References](#references)
- [Contact](#contact)

## Platform Capabilities

- **Containerisation:** Multi-stage builds, layer caching, minimal base images, non-root users, and `.dockerignore`.
- **Image Security:** Software composition analysis (Trivy), static analysis (Bandit), immutable ECR repositories with scan-on-push, and documented risk acceptance.
- **AWS Foundations:** Multi-AZ VPC with public/private subnets, regional NAT gateway, resource-referenced security groups, least-privilege IAM roles, IMDSv2, and SSM Session Manager.
- **Self-Managed Kubernetes:** `kubeadm`, `containerd` (`SystemdCgroup`), Calico VXLAN networking, ECR credential provider, and CA-signed kubelet serving certificates.
- **Kubernetes Workloads & Scaling:** PostgreSQL StatefulSet on encrypted `gp3` EBS volumes, stateless Deployments with split liveness/readiness probes, and HorizontalPodAutoscalers.
- **Secrets & Runtime Security:** AWS Secrets Manager + External Secrets Operator, `etcd` encryption at rest, Calico NetworkPolicies, `restricted` Pod Security Admission, Nginx edge hardening, and a least-privilege database user.

## Architecture

### AWS Network & Security

![AWS network and security: users reach the ALB through the internet gateway; the ALB and the nodes each sit behind their own security group; nodes run in private subnets across three Availability Zones](docs/architecture-network.svg)

- Only the ALB is reachable from the internet, and its security group admits port 80 from allowed IP addresses only.
- Nodes have no public IPs. Their security group accepts NodePort `30080` only from the ALB's security group, and Kubernetes ports only from other nodes.
- Outbound traffic from private subnets (image pulls, AWS APIs, SSM) leaves through a regional NAT gateway.

### Service Communication Within the Cluster

![Service communication within the cluster: the web, API and data tiers, the NetworkPolicy-allowed connections between them, and how the database credentials reach the pods](docs/architecture-cluster.svg)

- Traffic flows strictly one way: `web → api` (port 5000) and `api → postgres` (port 5432). Default-deny NetworkPolicies block everything else.
- Database credentials sync from AWS Secrets Manager via the External Secrets Operator. The API receives only the least-privilege application user; only Postgres receives the superuser credentials.
- **Split Health Probes:** The API exposes `/healthz` (liveness: process alive, no DB check) and `/readyz` (readiness: DB reachable, returns `503` if not). A database outage removes API pods from the Service without triggering crash-restart loops, and they rejoin automatically once the database recovers.

| Layer | Component | Kubernetes Object | Exposure |
|---|---|---|---|
| Entry point | Application Load Balancer (3 public subnets) | AWS (outside the cluster) | Port 80, allowed IPs only |
| Frontend | Nginx: static files & reverse proxy | Deployment `web`, Service `web` (NodePort 30080) | Only from ALB security group |
| Backend | Flask REST API under Gunicorn | Deployment `api`, Service `api` (ClusterIP) | Internal only |
| Data | PostgreSQL 19 | StatefulSet `postgres`, headless Service, PVC | Internal only |

## Tech Stack

| Area | Tools |
|---|---|
| Workload Stack | Python 3.13 (Flask, Gunicorn), PostgreSQL 19, Nginx (unprivileged, Alpine) |
| Containers | Docker (multi-stage builds), Docker Compose |
| Security | Trivy (SCA), Bandit (SAST), ECR scan-on-push, Pod Security (`restricted`), Calico NetworkPolicies, `etcd` encryption at rest, Nginx CSP & rate limiting |
| Secrets | AWS Secrets Manager, External Secrets Operator v2.14 |
| Registry | Amazon ECR (immutable tags, lifecycle policy) |
| Cloud | AWS EC2 (`c7i-flex.large`), VPC (regional NAT gateway), IAM, SSM, EBS, ALB |
| Kubernetes | `kubeadm` v1.36, `containerd` 2.2, Calico v3.32 (VXLAN), AWS EBS CSI driver, `metrics-server`, ECR credential provider |
| Provisioning | AWS CLI scripts (`infra/`), EC2 user-data & cluster scripts (`cluster/`), `k8s/deploy.sh` |

## Repository Structure

```text
.
├── backend/                  Flask API and its Dockerfile
├── frontend/                 Static UI, Nginx config template, and Dockerfile
├── db/
│   ├── app-user.sh           Creates the API's least-privilege database user (runs first)
│   └── init.sql              Database schema and seed data
├── docs/                     Architecture diagrams
├── compose.yaml              Local three-tier stack
├── .env.example              Template for local development only (.env is never committed)
├── infra/                    AWS provisioning scripts (run in order via AWS CLI)
│   ├── 00-env.sh             Shared settings; resource IDs saved outside the repo
│   ├── 10-ecr.sh             ECR repositories
│   ├── 15-secrets.sh         Database credentials in Secrets Manager, randomly generated
│   ├── 20-network.sh         VPC, public and private subnets in three AZs, routing
│   ├── 21-nat.sh             Regional NAT gateway (up | down | status)
│   ├── 30-security-groups.sh Node and ALB security groups
│   ├── 40-iam.sh             Node IAM role, scoped to one secret
│   ├── 50-instances.sh       Control plane and workers, one per AZ, self-configuring
│   ├── 60-target-group.sh    ALB target group (workers on NodePort 30080)
│   ├── 70-alb.sh             ALB (up | down | status)
│   ├── session.sh            Start or stop a working session (NAT, nodes, ALB)
│   ├── 99-teardown.sh        Delete the whole environment
│   ├── ecr-lifecycle.json
│   └── node-trust-policy.json
├── cluster/                  Node bootstrap & cluster initialisation scripts
│   ├── user-data.sh          First boot: clones this repo and runs node-bootstrap.sh
│   ├── node-bootstrap.sh     Kernel settings, containerd, Kubernetes packages, ECR credential provider
│   ├── control-plane-init.sh kubeadm init with etcd encryption, and cluster add-ons
│   ├── calico-installation.yaml
│   └── approve-kubelet-csrs.sh
└── k8s/                      Application manifests
    ├── 00-namespace.yaml     Pod Security: restricted
    ├── 01-storageclass.yaml
    ├── 02-config.yaml
    ├── 03-secretstore.yaml   AWS Secrets Manager backend
    ├── 04-externalsecret.yaml
    ├── 05-networkpolicies.yaml
    ├── 10-postgres.yaml
    ├── 20-api.yaml
    ├── 30-web.yaml
    ├── 40-hpa.yaml
    └── deploy.sh
```

## Container Strategy & Image Security

| Image | Size | HIGH + CRITICAL Findings (Trivy) |
|---|---|---|
| Naive single-stage build on `python:3.13` | 1.68 GB | 493 (5 critical) |
| `kit-tracker/api` (final, multi-stage `3.13-slim`) | **247 MB (-85%)** | **56 HIGH, 0 critical, 0 in Python packages** |
| `kit-tracker/web` (final, `nginx-unprivileged:1.30-alpine`) | **92.6 MB** | **33 → 0** |

- **Backend (`kit-tracker/api`):** Multi-stage build installs dependencies into `/opt/venv` and copies only the venv and app code into the slim runtime stage. `pip` is removed from the final image. Runs as non-root UID `10001` under Gunicorn (2 workers) on port `5000`. Remaining OS-level findings have no upstream fix and are documented as accepted risk.
- **Frontend (`kit-tracker/web`):** Runs as non-root UID `101` on port `8080`. Renders `API_UPSTREAM` at startup so the exact same image runs in Compose and Kubernetes. Enforces strict CSP headers, exposes `/nginx-health` for probes/ALB health checks, and rate-limits auth endpoints (10 req/min per IP, burst 5).
- **Database:** Uses official `postgres:19` unchanged, configured via environment variables and init scripts.
- **Layered Scanning:** Trivy (SCA), Bandit (SAST on Python source), and ECR scan-on-push are combined with `restricted` Pod Security Admission—because a clean package scan does not guarantee secure runtime configuration.

## Setup & Deployment Runbooks

Expand any section below for the full step-by-step commands and architectural details.

<details>
<summary><strong>1. Running Locally with Docker Compose</strong></summary>

```bash
cp .env.example .env          # set real local passwords
docker compose up -d --build
docker compose ps             # all three services should be healthy
```

Open `http://localhost:8080`.

- **Start-up order:** Healthchecks and `depends_on: condition: service_healthy` ensure Postgres is ready before the API starts, and the API is ready before Nginx starts.
- **Isolation & persistence:** Postgres runs on an `internal` network with no outbound route, using named volume `db-data` mounted at `/var/lib/postgresql` (Postgres 18+ data root). `db/app-user.sh` creates the least-privilege DB user before `init.sql` runs.
- **Teardown:** `docker compose down` preserves data; `docker compose down -v` wipes the volume (required if `db/` init scripts change).

</details>

<details>
<summary><strong>2. Publishing Images to Amazon ECR</strong></summary>

Repositories are private, with **immutable tags**, scan-on-push, AES-256 encryption, and a lifecycle policy keeping the newest 10 images (`infra/10-ecr.sh`).

```bash
export ACCOUNT_ID=<aws-account-id>
REGISTRY=$ACCOUNT_ID.dkr.ecr.eu-west-2.amazonaws.com
VERSION=1.1.0
SHA=$(git rev-parse --short HEAD)

aws ecr get-login-password --region eu-west-2 | docker login --username AWS --password-stdin "$REGISTRY"

for svc in api:backend web:frontend; do
  name=${svc%%:*}; dir=${svc##*:}
  docker build --provenance=false -t "$REGISTRY/kit-tracker/$name:$VERSION" -t "$REGISTRY/kit-tracker/$name:$SHA" "$dir"
  docker push "$REGISTRY/kit-tracker/$name:$VERSION"
  docker push "$REGISTRY/kit-tracker/$name:$SHA"
done
```

- **Tagging:** Semantic version tag for releases + Git SHA tag for commit traceability.
- **`--provenance=false`:** Prevents Docker from pushing an OCI image index that ECR basic scanning cannot parse.

</details>

<details>
<summary><strong>3. AWS Infrastructure Setup</strong></summary>

Numbered AWS CLI scripts in `infra/` provision the environment in order and save resource IDs to `~/.kit-tracker-ids` outside the repo.

```bash
export MY_IP=<your-public-ip>
./infra/10-ecr.sh                  # skip if repositories already exist
./infra/15-secrets.sh
./infra/20-network.sh
./infra/21-nat.sh up
./infra/30-security-groups.sh
./infra/40-iam.sh
./infra/50-instances.sh            # nodes self-configure at first boot
./infra/60-target-group.sh
```

| Resource | Design |
|---|---|
| VPC & Subnets | `10.0.0.0/16` (`eu-west-2`), 3 public subnets (ALB only), 3 private subnets (nodes, no public IPs) |
| NAT Gateway | Single **regional** NAT gateway spanning all 3 AZs; created/deleted per session |
| Nodes | Control plane (2a), Worker 1 (2b), Worker 2 (2c); `c7i-flex.large`, Ubuntu 24.04, 20 GiB encrypted `gp3` |
| IAM & IMDSv2 | Node role scoped to SSM, ECR read-only, EBS CSI, and `GetSecretValue` on `kit-tracker/db`; IMDSv2 enforced (hop limit 2) |
| Address Plan | VPC `10.0.0.0/16`, pods `192.168.0.0/16`, Services `10.96.0.0/12` (non-overlapping) |

</details>

<details>
<summary><strong>4. Kubernetes Cluster Bootstrap (kubeadm)</strong></summary>

Each node configures itself via EC2 `user-data` (~5 minutes). Connect via AWS SSM Session Manager:

```bash
# Control plane
cloud-init status --wait
git clone https://github.com/ayo-adeboyejo/devops-m02-docker-k8s-kit-tracker.git && cd devops-m02-docker-k8s-kit-tracker
./cluster/control-plane-init.sh      # prints the join command

# Each worker
cloud-init status --wait
sudo kubeadm join <control-plane-ip>:6443 --token <token> --discovery-token-ca-cert-hash sha256:<hash>

# Control plane, after workers join
./cluster/approve-kubelet-csrs.sh
kubectl get nodes                    # all Ready
```

- **`containerd` (`SystemdCgroup = true`):** Matches the kubelet cgroup driver for pod stability.
- **Calico (VXLAN):** Encapsulates cross-node pod traffic so EC2 source/destination checks do not drop packets.
- **ECR Credential Provider:** Exchanges the node IAM role for short-lived ECR tokens with no passwords on disk.
- **AWS EBS CSI Driver + `ebs-gp3`:** Dynamic encrypted EBS volumes using `WaitForFirstConsumer` for AZ alignment.
- **`metrics-server` (`serverTLSBootstrap`):** Verifies CA-signed kubelet certificates instead of skipping TLS checks.

</details>

<details>
<summary><strong>5. Deploying to Kubernetes & Exposing via ALB</strong></summary>

On the control plane:

```bash
export ACCOUNT_ID=<aws-account-id>
./k8s/deploy.sh
```

`deploy.sh` is idempotent: it applies the namespace/StorageClass, builds the `db-init` ConfigMap, waits for `db-credentials` to sync from Secrets Manager, injects `${ACCOUNT_ID}` via `envsubst` (keeping it out of Git), applies NetworkPolicies and workloads, and waits for rollouts.

Every container sets CPU/memory requests and a memory limit; CPU limits are intentionally omitted to avoid unnecessary throttling.

**Exposing via ALB (from workstation):**

Because a `kubeadm` cluster has no cloud controller to provision `type: LoadBalancer` Services, the ALB is managed explicitly and targets workers on NodePort `30080`:

```bash
./infra/70-alb.sh up       # create ALB + listener, show target health and URL
./infra/70-alb.sh status
./infra/70-alb.sh down     # delete after session to avoid hourly charges
```

Health checks on `/nginx-health` remove an unhealthy worker within ~20 seconds.

</details>

## Configuration and Secrets

| Setting | Compose (Local) | Kubernetes | Committed? |
|---|---|---|---|
| DB name, users, passwords | `.env` | AWS Secrets Manager `kit-tracker/db` → ESO → Secret `db-credentials` | **No** (generated randomly) |
| `DB_HOST`, `API_UPSTREAM` | `compose.yaml` | ConfigMap `app-config` | Yes (non-sensitive) |
| Init scripts | bind-mounted `db/` | ConfigMap `db-init` | Yes |
| AWS Account ID | n/a | Substituted at deploy time via `envsubst` | **No** |

**Trade-off:** Because the node IAM role grants secret access at the node level, any pod on that node could theoretically read it. On EKS, **EKS Pod Identity** or **IRSA** would scope access strictly to the External Secrets Operator pod.

## Security Controls

| Control | Where | Effect |
|---|---|---|
| Private subnets & Security Groups | `infra/20-network.sh`, `30-security-groups.sh` | No public node IPs; NodePort `30080` only from ALB SG; no SSH (port 22) |
| NetworkPolicies | `k8s/05-networkpolicies.yaml` | Default deny; allows only `web → api:5000`, `api → postgres:5432`, and DNS |
| Pod Security `restricted` | `k8s/00-namespace.yaml` | Enforces non-root, no privilege escalation, dropped Linux caps, default seccomp |
| Read-only root filesystems | `k8s/20-api.yaml`, `30-web.yaml` | API and Nginx write only to dedicated `emptyDir` mounts |
| Least-privilege DB user | `db/app-user.sh` | API can read/write rows only—cannot alter schemas or create roles |
| Secrets Manager + `etcd` encryption | `infra/15-secrets.sh`, `control-plane-init.sh` | KMS-encrypted secret synced hourly; encrypted with `secretbox` in `etcd` |
| IMDSv2 & encrypted disks | `infra/50-instances.sh` | Blocks SSRF credential theft; EBS volumes encrypted at rest |
| Edge Hardening | `frontend/nginx/` | Strict Content Security Policy, `server_tokens off`, and rate-limited auth endpoints |

## Autoscaling

`metrics-server` scrapes CPU metrics every 15 seconds. HPAs scale `api` (2–6 replicas) and `web` (2–4 replicas) targeting **70% CPU utilisation** with a 2-minute scale-down stabilisation window. Deployments omit `replicas` so redeploying never overrides HPA state.

```bash
kubectl create namespace loadtest
kubectl -n loadtest run load --image=busybox:1.37 --restart=Never -- \
  sh -c 'while true; do wget -q -O /dev/null http://api.kit-tracker:5000/readyz; done'
kubectl -n kit-tracker get hpa api -w
kubectl delete namespace loadtest
```

## Verification

All 18 platform, security, resilience, and end-to-end checks were executed against the live cluster.

<details>
<summary><strong>View Full 18-Point Verification Matrix</strong></summary>

| Test | Command or Action | Expected Result |
|---|---|---|
| Cluster health | `kubectl get nodes` | 3 nodes `Ready` |
| Cross-node pod networking | Ping between pods on different workers | 0% packet loss over VXLAN |
| Cluster DNS | `nslookup kubernetes.default.svc.cluster.local` | Resolves to `10.96.0.1` |
| ECR pulls | Pod using ECR image on each worker | `Running` with no stored credentials |
| Persistent storage | Test PVC and pod | `Bound`, data written and read |
| Secret sync | `kubectl -n kit-tracker get externalsecret` | `db-credentials` shows `SecretSynced`, `Ready` |
| Encryption at rest | Read Secret directly from `etcd` on control plane | Value starts with `k8s:enc:secretbox:v1:key1` |
| Pod Security | `kubectl -n kit-tracker run test --image=busybox:1.37` | Rejected: violates `restricted` |
| NetworkPolicies | From a `web` pod, connect to `postgres:5432` | Times out |
| Least privilege | As app user, `CREATE TABLE x (id int);` | `permission denied for schema public` |
| API auth | `curl -i http://<alb-dns>/api/kit` | `401 Unauthorized` |
| Edge rate limit | 8 rapid `POST /api/auth/login` requests | 7th and 8th return `429` |
| End to end | Browser via ALB URL | Sign up, CRUD, and sign out work |
| Self-healing | `kubectl -n kit-tracker delete pod -l app=api` | Replacements created within seconds |
| Persistence | `kubectl -n kit-tracker delete pod postgres-0` | Same pod & volume return; data intact |
| Autoscaling | Load test above | HPA scales `api` out and back in |
| ALB failover | Scale `web` to 0, then back to 2 | Targets go unhealthy (503), then recover |
| Nodes not exposed | `aws ec2 describe-instances ... PublicIpAddress` | `None` for every node |

</details>

## Production Gaps

This environment is optimised for hands-on learning and low cost. Before running this as a production workload, I would make the following upgrades:

| Area | Current Setup | Production Upgrade |
|---|---|---|
| Control Plane | Single control-plane node | Amazon EKS (or 3-node stacked `etcd` control plane across AZs) |
| Database & Backups | Single-AZ Postgres StatefulSet, no backups | Amazon RDS Multi-AZ with automated failover, backups, and managed rotation |
| Traffic & TLS | HTTP on port 80 (IP-restricted SG) | HTTPS (443) via ACM + Route 53 + AWS WAF; AWS Load Balancer Controller |
| Secret Scoping | Node IAM role | EKS Pod Identity / IRSA scoped strictly to ESO; `etcd` KMS encryption |
| Provisioning & CI/CD | Ordered AWS CLI/Bash scripts & manual builds | Terraform (remote state), GitHub Actions (OIDC), and Argo CD (GitOps) |
| Observability | `kubectl top` & pod logs | Prometheus, Grafana, centralised logging, and alerting |

## Learnings and Challenges

- **ECR Credential Provider 404 on v1.36:** Every kubelet failed (`NotReady`) because the plugin binary wasn't published for Kubernetes 1.36, causing a silent 404 while kubelet flags still referenced it. Because the credential provider uses a stable API (`v1`), I pinned `v1.31.0` and updated the bootstrap script to fail fast and verify downloads before touching kubelet flags.
- **Nginx worked in Compose, would have failed in Kubernetes:** Moving shared proxy headers into `/etc/nginx/conf.d/` worked locally, but in Kubernetes the read-only root filesystem mounts an `emptyDir` over `/etc/nginx/conf.d`, shadowing baked files. Relocated the include to `/etc/nginx/snippets/` before pushing—critical because immutable ECR tags cannot be overwritten.
- **ECR `ScanNotFoundException`:** Newer Docker Buildx defaults attach provenance attestations, creating an OCI image index that ECR basic scanning cannot read. Rebuilt with `--provenance=false` under a new version tag.
- **Self-signed kubelet certs & `metrics-server`:** Enabled `serverTLSBootstrap: true` and approved node-originated CSRs instead of disabling TLS verification with `--kubelet-insecure-tls`.
- **Postgres 18+ volume path:** Postgres 19 stores data under `/var/lib/postgresql/<major>/docker` and declares `/var/lib/postgresql` as its volume; updated both Compose and StatefulSet mounts to avoid writing to anonymous volumes.
- **ALB recreation race condition:** Running `70-alb.sh down` immediately followed by `up` triggered `TargetGroupAssociationLimit` while AWS finished releasing the target group. Resolved by waiting for target group detachment before recreating.

## Cost Control and Teardown

Hourly billed resources (regional NAT gateway and ALB) exist only during active sessions:

```bash
./infra/session.sh up      # NAT gateway -> start EC2 nodes -> ALB
./infra/session.sh down    # ALB -> stop EC2 nodes -> NAT gateway
```

Stopped instances retain their EBS volumes, private IPs, and cluster state. To delete the entire environment cleanly:

```bash
kubectl delete namespace kit-tracker        # on control plane (cleans up EBS PVCs)
./infra/99-teardown.sh                      # on workstation (add --include-ecr to remove images)
```

## References

- [Kubernetes: Creating a cluster with kubeadm](https://kubernetes.io/docs/setup/production-environment/tools/kubeadm/create-cluster-kubeadm/)
- [Kubernetes: Kubelet image credential provider](https://kubernetes.io/docs/tasks/administer-cluster/kubelet-credential-provider/)
- [Kubernetes: Pod Security Standards](https://kubernetes.io/docs/concepts/security/pod-security-standards/) & [Encrypting data at rest](https://kubernetes.io/docs/tasks/administer-cluster/encrypt-data/)
- [External Secrets Operator: AWS Secrets Manager](https://external-secrets.io/latest/provider/aws-secrets-manager/)
- [Calico](https://docs.tigera.io/calico/latest/about/) | [AWS EBS CSI Driver](https://github.com/kubernetes-sigs/aws-ebs-csi-driver) | [metrics-server](https://github.com/kubernetes-sigs/metrics-server) | [Trivy](https://trivy.dev/)

## Contact

[![LinkedIn](https://img.shields.io/badge/LinkedIn-Ayodeji-0A66C2?style=for-the-badge&logo=linkedin&logoColor=white)](https://www.linkedin.com/in/ayodejiadeboyejo)