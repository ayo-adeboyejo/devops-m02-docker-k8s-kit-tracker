# Kit Tracker: Containerised Three-Tier App on Self-Managed Kubernetes (AWS)

![Docker](https://img.shields.io/badge/Docker-2496ED?logo=docker&logoColor=white)
![Kubernetes](https://img.shields.io/badge/Kubernetes-v1.36-326CE5?logo=kubernetes&logoColor=white)
![AWS](https://img.shields.io/badge/AWS-EC2%20%7C%20ECR%20%7C%20ALB%20%7C%20EBS%20%7C%20Secrets%20Manager-FF9900?logo=amazonwebservices&logoColor=white)
![Calico](https://img.shields.io/badge/Calico-v3.32-FB8C00)
![External Secrets](https://img.shields.io/badge/External%20Secrets%20Operator-v2.14-5B4FE9)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-19-4169E1?logo=postgresql&logoColor=white)
![Python](https://img.shields.io/badge/Python-3.13-3776AB?logo=python&logoColor=white)
![Flask](https://img.shields.io/badge/Flask-000000?logo=flask&logoColor=white)
![Nginx](https://img.shields.io/badge/Nginx-009639?logo=nginx&logoColor=white)
![Trivy](https://img.shields.io/badge/Trivy-1904DA?logo=aquasecurity&logoColor=white)

Kit Tracker is a three-tier application for tracking production kit: what equipment exists, who has it, and when it was checked out and returned. Teams sign up and sign in, then work from a shared dashboard. It is built with Flask, PostgreSQL and Nginx, containerised with hardened multi-stage images, run locally with Docker Compose, and deployed to a Kubernetes cluster that I built with kubeadm on AWS EC2: nodes in private subnets across three Availability Zones, behind an Application Load Balancer, with credentials held in AWS Secrets Manager.

**Demo:** [video walkthrough](#) _(link to be added)_

## Why this project

I wanted to solve a real kit-tracking problem in my organisation, and to solidify my Kubernetes knowledge as part of my DevOps course. Building the cluster myself with kubeadm, rather than using a managed service such as EKS, meant working through every layer that a managed service normally hides: node preparation, the container runtime, pod networking, image pull credentials, storage drivers, metrics and load balancing.

## Table of Contents

- [Learning Objectives](#learning-objectives)
- [Architecture](#architecture)
- [Tech Stack](#tech-stack)
- [Repository Structure](#repository-structure)
- [The Application](#the-application)
- [Container Strategy](#container-strategy)
- [Image Security](#image-security)
- [Running Locally with Docker Compose](#running-locally-with-docker-compose)
- [Publishing Images to Amazon ECR](#publishing-images-to-amazon-ecr)
- [Infrastructure Setup (AWS)](#infrastructure-setup-aws)
- [Kubernetes Cluster Setup](#kubernetes-cluster-setup)
- [Deploying to Kubernetes](#deploying-to-kubernetes)
- [Configuration and Secrets](#configuration-and-secrets)
- [Security Controls](#security-controls)
- [Exposing the App: ALB in front of the NodePort](#exposing-the-app-alb-in-front-of-the-nodeport)
- [Autoscaling](#autoscaling)
- [Verification](#verification)
- [Production Gaps](#production-gaps)
- [Learnings and Challenges](#learnings-and-challenges)
- [Cost Control and Teardown](#cost-control-and-teardown)
- [References](#references)
- [Contact](#contact)

## Learning Objectives

- **Containerisation:** multi-stage builds, layer caching, minimal base images, non-root users and `.dockerignore`.
- **Image security:** software composition analysis with Trivy, interpreting and reducing findings, and documenting accepted risk.
- **Docker Compose:** health-checked start-up ordering, named volumes, environment-based secrets and network segmentation.
- **Container registries:** private, immutable Amazon ECR repositories with scan on push and lifecycle policies.
- **AWS foundations:** a VPC with public and private subnets across three AZs, a regional NAT gateway, security groups, IAM roles, IMDSv2 and Session Manager access with no SSH.
- **Self-managed Kubernetes:** kubeadm, containerd, Calico VXLAN networking and the ECR credential provider.
- **Kubernetes workloads:** StatefulSet with persistent EBS storage, Deployments with probes, Services and ConfigMaps.
- **Application security:** Argon2 password hashing, server-side sessions in `HttpOnly` cookies, a Content Security Policy and rate-limited sign-in.
- **Secrets and security:** AWS Secrets Manager with the External Secrets Operator, etcd encryption at rest, NetworkPolicies, the `restricted` Pod Security level and a least-privilege database user.
- **Production patterns:** Application Load Balancer, HorizontalPodAutoscaler, self-configuring nodes (EC2 user-data) and infrastructure provisioning captured as scripts.

> The focus of this project is the platform: how the application is built, shipped, run and exposed. The application itself is deliberately simple.

## Architecture

### AWS network and security

![AWS network and security: users reach the ALB through the internet gateway; the ALB and the nodes each sit behind their own security group; nodes run in private subnets across three Availability Zones](docs/architecture-network.svg)

- Only the ALB is reachable from the internet, and its security group admits port 80 from allowed IP addresses only.
- The nodes have no public IPs. Their security group accepts the NodePort only from the ALB's security group, and Kubernetes ports only from other nodes.
- Outbound traffic from the private subnets (image pulls, AWS APIs) leaves through the regional NAT gateway. Administration uses Session Manager, with no SSH.

### Service communication within the cluster

![Service communication within the cluster: the web, API and data tiers, the NetworkPolicy-allowed connections between them, and how the database credentials reach the pods](docs/architecture-cluster.svg)

- Traffic flows one way through the tiers: web to API on port 5000, API to Postgres on port 5432. The NetworkPolicies deny everything else, so the web tier cannot reach the database directly.
- The database credentials come from AWS Secrets Manager through the External Secrets Operator. The API receives only the application user's password; only Postgres receives the superuser's.

| Layer | Component | Kubernetes object | Exposure |
|---|---|---|---|
| Entry point | Application Load Balancer, three public subnets | (AWS, outside the cluster) | Port 80, from allowed IP addresses only |
| Frontend | Nginx: static files and reverse proxy | Deployment `web`, Service `web` (NodePort 30080) | Only from the ALB security group |
| Backend | Flask REST API under Gunicorn | Deployment `api`, Service `api` (ClusterIP) | Internal only |
| Data | PostgreSQL 19 | StatefulSet `postgres`, headless Service, PVC | Internal only |

## Tech Stack

| Area | Tools |
|---|---|
| Application | Python 3.13, Flask, Gunicorn, argon2-cffi, PostgreSQL 19, Nginx (unprivileged, Alpine), vanilla JavaScript |
| Containers | Docker, multi-stage builds, Docker Compose |
| Security | Argon2id password hashing, Content Security Policy, Nginx rate limiting, Trivy (SCA), Bandit (SAST), ECR scan on push, Pod Security admission (`restricted`), Calico NetworkPolicies, etcd encryption at rest |
| Secrets | AWS Secrets Manager, External Secrets Operator v2.14 |
| Registry | Amazon ECR (immutable tags, lifecycle policy) |
| Cloud | AWS EC2 (`c7i-flex.large`), VPC with a regional NAT gateway, IAM, Systems Manager, EBS, Elastic Load Balancing |
| Kubernetes | kubeadm v1.36, containerd 2.2, Calico v3.32 (VXLAN), AWS EBS CSI driver, metrics-server, ECR credential provider |
| Provisioning | AWS CLI scripts (`infra/`), EC2 user-data and cluster scripts (`cluster/`), `k8s/deploy.sh` |

## Repository Structure

```
.
├── backend/                  Flask API and its Dockerfile
├── frontend/                 Static UI (landing, sign-in, dashboard), Nginx config and Dockerfile
│   └── fonts/                Figtree, self-hosted (SIL Open Font License)
├── db/
│   ├── app-user.sh           Creates the API's least-privilege database user (runs first)
│   └── init.sql              Schema, including users and sessions, and seed data
├── docs/                     Architecture diagrams
├── compose.yaml              Local three-tier stack
├── .env.example              Template for local development only (.env is never committed)
├── infra/                    AWS provisioning, run from a workstation with the AWS CLI
│   ├── 00-env.sh             Shared settings; resource IDs are saved outside the repo
│   ├── 10-ecr.sh             ECR repositories
│   ├── 15-secrets.sh         Database credentials in Secrets Manager, randomly generated
│   ├── 20-network.sh         VPC, public and private subnets in three AZs, routing
│   ├── 21-nat.sh             Regional NAT gateway up | down | status
│   ├── 30-security-groups.sh Node and ALB security groups
│   ├── 40-iam.sh             Node IAM role, scoped to one secret
│   ├── 50-instances.sh       Control plane and workers, one per AZ, self-configuring
│   ├── 60-target-group.sh    ALB target group (workers on the NodePort)
│   ├── 70-alb.sh             ALB up | down | status
│   ├── session.sh            Start or stop a working session (NAT, nodes, ALB)
│   ├── 99-teardown.sh        Delete the whole environment
│   ├── ecr-lifecycle.json
│   └── node-trust-policy.json
├── cluster/                  Run on the nodes
│   ├── user-data.sh          First boot: clones this repo and runs node-bootstrap.sh
│   ├── node-bootstrap.sh     Kernel settings, containerd, Kubernetes packages, ECR credential provider
│   ├── control-plane-init.sh kubeadm init with etcd encryption, and cluster add-ons
│   ├── calico-installation.yaml
│   └── approve-kubelet-csrs.sh
└── k8s/                      Application manifests
    ├── 00-namespace.yaml     Pod Security: restricted
    ├── 01-storageclass.yaml
    ├── 02-config.yaml
    ├── 03-secretstore.yaml   Where to read secrets: AWS Secrets Manager
    ├── 04-externalsecret.yaml
    ├── 05-networkpolicies.yaml
    ├── 10-postgres.yaml
    ├── 20-api.yaml
    ├── 30-web.yaml
    ├── 40-hpa.yaml
    └── deploy.sh
```

## The Application

- **Frontend:** a static HTML, CSS and JavaScript interface served by Nginx: a landing page, sign-up and sign-in, a dashboard, and pages for kit, checkouts, productions and crew, in light and dark themes. Nginx also proxies `/api/*` and `/readyz` to the backend, so the browser only ever talks to one origin.
- **Accounts:** anyone can create an account, and every account sees the same team data. All `/api/*` routes except `/api/auth/*` return `401` without a valid session.
- **Backend:** a Flask REST API with CRUD endpoints for kit, crew, productions and checkouts, sign-up, sign-in and sign-out under `/api/auth`, plus two health endpoints:
  - `/healthz` (liveness): the process is running. It does not touch the database.
  - `/readyz` (readiness): the database is reachable. It returns `503` when it is not.
- **Database:** PostgreSQL, initialised by `db/init.sql` on first start with the schema and demo data: 28 kit items, 6 crew, 4 productions and 14 checkouts, 2 of them overdue. Dates are relative to the day the database is created, so the demo always looks current.

The split between `/healthz` and `/readyz` matters in Kubernetes: a database outage removes API pods from the Service without restarting them, and they rejoin by themselves when the database returns.

## Container Strategy

### Backend image (`kit-tracker/api`)

- **Multi-stage build on `python:3.13-slim`.** The builder stage installs dependencies into a virtual environment at `/opt/venv`. The final stage starts again from the slim base and copies in only that environment and the application code, so build tools never ship.
- **Layer caching.** `requirements.txt` is copied and installed before the code, so a code change reuses the cached dependency layer.
- **pip removed from the runtime image.** It is not needed at runtime, and its bundled libraries were the source of several findings.
- **Non-root:** runs as UID 10001 under Gunicorn (2 workers) on port 5000, logging to standard output.

### Frontend image (`kit-tracker/web`)

- Based on `nginx/nginx-unprivileged:1.30-alpine`, running as UID 101 on port 8080 (a non-root process cannot bind below 1024). OS packages are upgraded at build time.
- The backend address comes from the `API_UPSTREAM` environment variable, rendered into the Nginx config at start-up from a template. The same image runs unchanged in Compose and Kubernetes: build once, configure per environment.
- Security headers, including a strict Content Security Policy (scripts, styles and fonts from the same origin only), `server_tokens off`, gzip, and an `/nginx-health` endpoint for probes and the load balancer.
- Sign-in and sign-up are rate-limited to 10 attempts a minute per client IP (burst of 5). The client IP is read from `X-Forwarded-For`, trusted only from the VPC and pod network.
- The Figtree font is served from the image rather than Google Fonts, so no third party sees visitors' IP addresses and the CSP can stay same-origin.
- No multi-stage build is needed: there is nothing to compile.

### Database

The official `postgres:19` image is used unchanged. It is maintained upstream, configured entirely through environment variables and an init script, and its data lives in a volume, never in the image.

### Results

| Image | Size | HIGH + CRITICAL findings (Trivy) |
|---|---|---|
| Naive single-stage build on `python:3.13` | 1.68 GB | 493 (5 critical) |
| `kit-tracker/api` (final) | 247 MB (**-85%**) | 56 HIGH, **0 critical, 0 in Python packages** |
| `kit-tracker/web` (final) | 92.6 MB | 33 → **0** |

The remaining API findings are OS packages with no upstream fix. They were reviewed and accepted, to be picked up automatically when the base image is patched.

## Image Security

| Type | Examines | Tool used |
|---|---|---|
| SCA (software composition analysis) | Packages and dependencies in the image | Trivy, ECR scan on push |
| SAST (static analysis) | The application's own source code | Bandit (findings on dynamic SQL reviewed: identifiers come from a fixed allow-list, values are parameterised) |
| Configuration | Pod security settings | Pod Security admission: `restricted` enforced on the namespace |

A clean image scan does not mean a secure application: Trivy reads package versions, not the code or the runtime configuration, which is why the layers above are combined.

```bash
trivy image --severity HIGH,CRITICAL kit-tracker-api:1.1.0
trivy image --severity HIGH,CRITICAL kit-tracker-web:1.1.0
```

## Running Locally with Docker Compose

```bash
cp .env.example .env          # then set real passwords
docker compose up -d --build
docker compose ps             # all three services should be healthy
```

Open <http://localhost:8080> and create an account.

- **Start-up order:** every service has a healthcheck, and `depends_on: condition: service_healthy` starts the API only once Postgres accepts connections, and Nginx only once the API is ready.
- **Secrets:** read from `.env`, which Git ignores and which is used only for local development. Required values use `${VAR:?}`, so Compose fails fast if one is missing.
- **Database users:** `db/app-user.sh` creates a least-privilege user before `init.sql` runs, and the API connects as that user, not the Postgres superuser.
- **Networks:** the database sits on an `internal` network with no route out. Only Nginx publishes a port.
- **Persistence:** the named volume `db-data` is mounted at `/var/lib/postgresql`, the data root for Postgres 18 and later.

```bash
docker compose down        # keeps the data
docker compose down -v     # deletes the data volume too
```

Init scripts run only when the data volume is empty. After pulling a change to `db/`, such as the `users` and `sessions` tables added in 1.1.0, run `docker compose down -v` once so the database is recreated. This deletes all data.

## Publishing Images to Amazon ECR

Repositories are private, with **immutable tags**, scan on push, AES-256 encryption and a lifecycle policy that keeps the newest 10 images (`infra/10-ecr.sh`).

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

- **Version tag** for releases, **Git SHA tag** to trace every image to its commit.
- **`--provenance=false`** pushes plain images. With provenance attestations, Docker pushes an image index, which ECR basic scanning cannot read.

## Infrastructure Setup (AWS)

All resources are created with the AWS CLI by the numbered scripts in `infra/`, run once and in order from a workstation. Resource IDs are saved to `~/.kit-tracker-ids`, outside the repository. The IAM user running them needs EC2, IAM, Systems Manager, ECR and Secrets Manager permissions.

```bash
export MY_IP=<your-public-ip>
./infra/10-ecr.sh                  # skip if the repositories already exist
./infra/15-secrets.sh
./infra/20-network.sh
./infra/21-nat.sh up
./infra/30-security-groups.sh
./infra/40-iam.sh
./infra/50-instances.sh            # nodes configure themselves at first boot
./infra/60-target-group.sh
```

| Resource | Design |
|---|---|
| VPC | `10.0.0.0/16` in `eu-west-2`, DNS hostnames enabled |
| Public subnets | `10.0.0.0/24`, `10.0.1.0/24`, `10.0.2.0/24` in 2a, 2b, 2c: the ALB only |
| Private subnets | `10.0.10.0/24`, `10.0.11.0/24`, `10.0.12.0/24` in 2a, 2b, 2c: the nodes, with no public IPs |
| NAT gateway | One **regional** NAT gateway for the nodes' outbound traffic (images, packages, Session Manager). It spans all three AZs, so losing one AZ does not cut the others off, and AWS manages its Elastic IPs. Created and deleted per session to save cost. |
| Nodes | Control plane in 2a, worker 1 in 2b, worker 2 in 2c; `c7i-flex.large` (2 vCPU, 4 GiB), Ubuntu 24.04, 20 GiB encrypted gp3 |
| Node bootstrap | EC2 user-data reads the node's name from its `Name` tag (instance metadata tags), clones this repository and runs `cluster/node-bootstrap.sh` |
| Node security group | 6443, 10250, UDP 4789, 5473 open **only between nodes** (the group references itself); 30080 **only from the ALB**; port 22 never opened |
| Database secret | `kit-tracker/db` in Secrets Manager: random 32-character passwords for the Postgres superuser and the application user |
| IAM node role | `AmazonSSMManagedInstanceCore`, `AmazonEC2ContainerRegistryReadOnly`, `AmazonEBSCSIDriverPolicy`, and `GetSecretValue` on the one database secret; no keys stored on the nodes |
| Instance metadata | IMDSv2 enforced (blocks SSRF credential theft); hop limit 2 so pods such as the EBS CSI driver and External Secrets Operator can reach it |
| Access | AWS Systems Manager Session Manager, with IAM-controlled, audited sessions and no inbound ports |
| Address plan | VPC `10.0.0.0/16`, pods `192.168.0.0/16`, Services `10.96.0.0/12`, none overlapping |

## Kubernetes Cluster Setup

Each node prepares itself at first boot (about 5 minutes). Then, using Session Manager:

```bash
# Control plane: wait for the bootstrap, clone the repo, create the cluster
cloud-init status --wait
git clone https://github.com/ayo-adeboyejo/devops-m02-docker-k8s-kit-tracker.git && cd devops-m02-docker-k8s-kit-tracker
./cluster/control-plane-init.sh      # prints the join command

# Each worker
cloud-init status --wait
sudo kubeadm join <control-plane-ip>:6443 --token <token> --discovery-token-ca-cert-hash sha256:<hash>

# Control plane, after the workers join
./cluster/approve-kubelet-csrs.sh
kubectl get nodes                    # all Ready
```

| Component | Why it is needed |
|---|---|
| containerd with `SystemdCgroup = true` | The container runtime. It and the kubelet must use the same cgroup driver, or pods become unstable. |
| Calico, VXLAN on all traffic | Pod networking. EC2's source/destination check drops unencapsulated pod traffic, so all pod traffic between nodes is encapsulated. |
| ECR credential provider | On kubeadm, the kubelet cannot use the node's IAM role for ECR by itself. This plugin exchanges the role for short-lived ECR tokens; nothing is stored on disk. |
| AWS EBS CSI driver + `ebs-gp3` StorageClass | Creates and attaches encrypted EBS volumes for PersistentVolumeClaims. `WaitForFirstConsumer` keeps each volume in the same AZ as its pod. |
| metrics-server, with `serverTLSBootstrap` | Supplies CPU and memory metrics for `kubectl top` and the HPA. Kubelets use CA-signed serving certificates, so metrics-server verifies them properly instead of using `--kubelet-insecure-tls`. |
| etcd encryption at rest | Secrets are encrypted with `secretbox` before they are written to etcd, instead of being stored base64-encoded. Configured in the kubeadm `ClusterConfiguration`. |
| External Secrets Operator (Helm) | Reads `kit-tracker/db` from AWS Secrets Manager with the node's IAM role and keeps the Kubernetes Secret `db-credentials` in sync. |

## Deploying to Kubernetes

On the control plane, from the repository root:

```bash
export ACCOUNT_ID=<aws-account-id>
./k8s/deploy.sh
```

No `.env` file and no password is needed on the node: credentials come from Secrets Manager.

`deploy.sh` is safe to re-run. It:

1. Applies the namespace and StorageClass.
2. Creates the `db-init` ConfigMap from the `db/` folder (`app-user.sh` and `init.sql`).
3. Applies the SecretStore and ExternalSecret, and waits until `db-credentials` has been synced from Secrets Manager.
4. Renders `${ACCOUNT_ID}` into the image addresses with `envsubst` (only that variable), so the account ID is never committed, and applies the NetworkPolicies and workloads.
5. Waits for Postgres, the API and the frontend to finish rolling out.

**Upgrading a running cluster to a release that changes `db/`:** the init scripts run only on an empty volume, so the database has to be recreated. This deletes all data:

```bash
kubectl -n kit-tracker delete statefulset postgres
kubectl -n kit-tracker delete pvc data-postgres-0
./k8s/deploy.sh
kubectl -n kit-tracker rollout restart deployment/api   # reconnect to the new database
```

| Manifest | Contents | Key decisions |
|---|---|---|
| `10-postgres.yaml` | StatefulSet, headless Service, `volumeClaimTemplate` (5 GiB) | Stable identity (`postgres-0`) and its own disk; runs as UID 999 with `fsGroup`; startup probe allows time for the init scripts |
| `20-api.yaml` | Deployment, ClusterIP Service | Readiness on `/readyz`, liveness on `/healthz`; connects as the application user; read-only root filesystem; spread across workers |
| `30-web.yaml` | Deployment, NodePort Service (30080) | Probes on `/nginx-health`; read-only root filesystem with writable `/tmp` and `/etc/nginx/conf.d`; spread across workers |
| `40-hpa.yaml` | HPAs for `api` (2–6) and `web` (2–4) | Target 70% of CPU request; 2-minute scale-down stabilisation |

**Resources:** every container sets CPU and memory requests and a memory limit. Memory is capped because running out of memory kills a container. CPU limits are left off because they throttle the app without protecting anything.

## Configuration and Secrets

| Setting | Compose (local development) | Kubernetes | Committed? |
|---|---|---|---|
| Database name, users, passwords | `.env` | AWS Secrets Manager `kit-tracker/db` → External Secrets Operator → Secret `db-credentials` | **No**; generated randomly by `infra/15-secrets.sh` and never written to disk |
| `DB_HOST`, `API_UPSTREAM` | `compose.yaml` | ConfigMap `app-config` | Yes (not sensitive) |
| Init scripts | bind-mounted `db/` folder | ConfigMap `db-init`, generated from the same folder | Yes |
| AWS account ID | n/a | Substituted at deploy time | **No** |
| AWS credentials | n/a | None needed: nodes use an IAM role | **No** |

**How the credentials flow:**

1. `infra/15-secrets.sh` generates two random passwords and stores them, with the database name and user names, as one JSON secret in Secrets Manager (encrypted with KMS, every read logged in CloudTrail).
2. The node IAM role may call `GetSecretValue` on that one secret only.
3. The External Secrets Operator, using the node role, copies each JSON key into the Kubernetes Secret `db-credentials` and refreshes it every hour.
4. Postgres reads the superuser and application-user values to initialise the database. The API reads only the application user's.

The Kubernetes Secret is encrypted in etcd by the API server, so the password is never stored in plain text in the cluster either.

**Trade-offs:** the node role grants the secret to the node, so any pod on that node could read it; on EKS, EKS Pod Identity would grant it to the operator alone. Rotating the password in Secrets Manager updates the Kubernetes Secret, but pods read environment variables only at start-up, and Postgres keeps its old password until it is changed in the database too, so rotation is a deliberate operation here (managed rotation is built in with Amazon RDS).

## Security Controls

| Control | Where | Effect |
|---|---|---|
| Private subnets | `infra/20-network.sh` | Nodes have no public IP; the only internet entry point is the ALB |
| Security groups | `infra/30-security-groups.sh` | Kubernetes ports only between nodes; NodePort only from the ALB; no SSH |
| NetworkPolicies | `k8s/05-networkpolicies.yaml` | Default deny in the namespace; only web → api (5000) and api → postgres (5432), plus DNS. Calico enforces them. |
| Pod Security `restricted` | `k8s/00-namespace.yaml` | Every pod runs as non-root, with no privilege escalation, no Linux capabilities and the default seccomp profile; anything else is rejected |
| Read-only root filesystems | `k8s/20-api.yaml`, `k8s/30-web.yaml` | The API and Nginx can only write to small, dedicated `emptyDir` volumes |
| Least-privilege database user | `db/app-user.sh` | The API can read and write rows but cannot change the schema or create roles |
| Secrets Manager + IAM scoping | `infra/15-secrets.sh`, `infra/40-iam.sh` | One secret, readable only by the node role |
| etcd encryption at rest | `cluster/control-plane-init.sh` | Kubernetes Secrets are encrypted before they reach etcd |
| IMDSv2, encrypted disks | `infra/50-instances.sh` | Blocks SSRF credential theft; data encrypted at rest |
| Password hashing | `backend/app/auth.py` | Passwords are stored only as Argon2id hashes (64 MiB, 3 passes); minimum 12 characters |
| Server-side sessions | `backend/app/auth.py`, `db/init.sql` | A random 256-bit token in an `HttpOnly`, `SameSite=Lax` cookie (`Secure` over HTTPS); the database keeps only its SHA-256, so a database leak does not expose live sessions; 7-day expiry; sign-out deletes the session |
| Sign-in hardening | `backend/app/auth.py`, `frontend/nginx/` | Same message and timing for an unknown email and a wrong password; rate limit at Nginx; JSON-only request bodies, which cross-site forms cannot send |
| Content Security Policy | `frontend/nginx/default.conf.template` | The page can only load its own scripts, styles and fonts, and cannot be framed |

## Exposing the App: ALB in front of the NodePort

A Service of `type: LoadBalancer` stays `<pending>` on this cluster, because a kubeadm cluster has no cloud controller to create the load balancer. The ALB is therefore created explicitly, which is exactly what that controller would automate:

```bash
./infra/70-alb.sh up       # create the ALB and listener, then show target health and the URL
./infra/70-alb.sh status
./infra/70-alb.sh down     # the ALB is billed hourly, so delete it after each session
```

- The ALB spans the three public subnets and forwards port 80 to the workers' NodePort 30080. The workers sit in private subnets in 2b and 2c.
- Health checks on `/nginx-health` remove an unhealthy node from rotation within about 20 seconds.
- The node security group accepts 30080 **only from the ALB's security group**, so the nodes are not reachable from the internet.
- Inside the cluster, kube-proxy spreads each connection evenly across ready `web` pods on any node (`externalTrafficPolicy: Cluster`).
- The target group, security groups and cluster do not depend on the ALB, so deleting and recreating it does not affect the app. Each new ALB gets a new DNS name, and users sign in again because the session cookie belongs to the old hostname.

**Allowing another IP address.** The rules live on the ALB's security group, so they survive `session.sh` and ALB recreation:

```bash
source infra/00-env.sh
aws ec2 authorize-security-group-ingress --group-id "$ALB_SG_ID" \
  --ip-permissions "IpProtocol=tcp,FromPort=80,ToPort=80,IpRanges=[{CidrIp=<ip>/32,Description=<who>}]"
aws ec2 revoke-security-group-ingress --group-id "$ALB_SG_ID" --protocol tcp --port 80 --cidr <ip>/32   # remove
```

## Autoscaling

`metrics-server` reports pod CPU. Every 15 seconds each HPA compares average usage with the pods' CPU **request** and adjusts the replica count to stay near 70%. The Deployments do not set `replicas`, so redeploying never overrides the HPA.

The load generator runs in its own `loadtest` namespace: the NetworkPolicies admit it to the API, and it stays outside the `restricted` namespace.

```bash
kubectl create namespace loadtest
kubectl -n loadtest run load --image=busybox:1.37 --restart=Never -- \
  sh -c 'while true; do wget -q -O /dev/null http://api.kit-tracker:5000/readyz; done'
kubectl -n kit-tracker get hpa api -w        # replicas rise above 2
kubectl delete namespace loadtest            # scales back to 2 after about 2 minutes
```

## Verification

| Test | Command or action | Expected result |
|---|---|---|
| Cluster health | `kubectl get nodes` | 3 nodes `Ready` |
| Cross-node pod networking | ping between pods pinned to different workers | 0% packet loss over VXLAN |
| Cluster DNS | `nslookup kubernetes.default.svc.cluster.local` from a pod | Resolves to `10.96.0.1` |
| ECR pulls | Pod using an ECR image on each worker | `Running` with no stored credentials |
| Persistent storage | Test PVC and pod | `Bound`, data written and read |
| Secret sync | `kubectl -n kit-tracker get externalsecret` | `db-credentials` shows `SecretSynced`, `Ready` |
| Encryption at rest | Read the Secret directly from etcd on the control plane | Value starts with `k8s:enc:secretbox:v1:key1`, not readable text |
| Pod Security | `kubectl -n kit-tracker run test --image=busybox:1.37` | Rejected: violates `restricted` |
| NetworkPolicies | From a web pod, connect to `postgres:5432` | Times out; only the API may reach the database |
| Least privilege | As the app user, `CREATE TABLE x (id int);` | `permission denied for schema public` |
| API needs a session | `curl -i http://<alb-dns>/api/kit` | `401 Unauthorized` |
| Sign-in rate limit | Eight quick `POST /api/auth/login` requests | The 7th and 8th return `429` |
| Passwords hashed | `SELECT email, left(password_hash, 30) FROM users;` as the superuser | `$argon2id$v=19$m=65536,t=3,p=4`, never the password |
| End to end | Browser via the ALB URL | Sign up, then CRUD works; sign out returns to the landing page |
| Self-healing | `kubectl -n kit-tracker delete pod -l app=api` | Replacements created within seconds |
| Persistence | `kubectl -n kit-tracker delete pod postgres-0` | Same pod name and volume return; data intact |
| Autoscaling | Load test above | HPA scales `api` out and back in |
| Load balancer failover | Scale `web` to 0, then back to 2 | Targets go unhealthy (503), then recover |
| Nodes not exposed | `aws ec2 describe-instances ... PublicIpAddress` | `None` for every node |

## Production Gaps

This environment is built to learn and demonstrate the moving parts at low cost. Private subnets across three AZs with a regional NAT gateway, Secrets Manager, NetworkPolicies, the `restricted` Pod Security level and etcd encryption are in place; a production deployment would also change the following:

| Area | Here | Production |
|---|---|---|
| Control plane | Single control-plane node | Three control-plane nodes (stacked etcd) across the AZs, or a managed control plane (EKS) |
| Traffic | HTTP on port 80, from allowed IP addresses only. Passwords cross the internet unencrypted, which is acceptable only because the ALB admits known addresses. | HTTPS on 443 with an ACM certificate, a Route 53 domain, optionally AWS WAF; a Gateway API controller for in-cluster routing. The session cookie becomes `Secure` automatically once the ALB sends `X-Forwarded-Proto: https`. |
| Accounts | Open sign-up into one shared team; no email verification or password reset | Invitations or SSO (OIDC), email verification, password reset, and roles |
| Database | Postgres StatefulSet on one EBS volume. An EBS volume lives in one AZ, so the database cannot move if that AZ or its worker fails. | Amazon RDS Multi-AZ, with automated backups, failover and managed password rotation |
| Backups | None | Scheduled `pg_dump` or snapshots to encrypted S3, with tested restores |
| Secret access | Node IAM role: any pod on a node could read the secret | EKS Pod Identity or IRSA, granting the secret to the operator only; etcd encryption keys in AWS KMS |
| Provisioning | Ordered AWS CLI and shell scripts, run once | Terraform for AWS, with remote state; GitOps (Argo CD) for the manifests |
| Cluster join | Join command copied by hand | Automated join, for example the token stored in Parameter Store, or managed node groups |
| Delivery | Images built and pushed by hand | CI/CD pipeline: test, scan, build, push, deploy, with OIDC instead of stored keys |
| Observability | `kubectl top`, logs | Prometheus, Grafana, centralised logging and alerting |

## Learnings and Challenges

### ECR credential provider: no binary for v1.36

**Problem:** after adding the credential provider flags, every kubelet exited with `plugin binary executable did not exist`, and all three nodes went `NotReady`.
**Cause:** the plugin is not published for v1.36 at the usual download locations, so the download returned `404` and the binary was never installed.
**Fix:** the kubelet talks to the plugin through a stable API (`credentialprovider.kubelet.k8s.io/v1`), so the plugin version need not match Kubernetes. The v1.31.0 build was available. The install script now stops if the download fails, verifies the file, tests the plugin by hand, and only then changes the kubelet's flags.

### `kubeadm init` run on a worker by mistake

**Problem:** `kubeadm init` failed on a worker node.
**Cause:** `--apiserver-advertise-address` pointed at the control plane's IP, which does not exist on the worker, so etcd could not bind to it and the control plane never became healthy. Without that flag, it would have succeeded and silently created a second cluster.
**Fix:** `kubeadm reset -f`, then remove `/etc/cni/net.d`, `/etc/kubernetes` and `~/.kube`. Prevention: a bash prompt that shows the hostname, set through the Session Manager shell profile.

### ECR images that could not be scanned

**Problem:** ECR returned `ScanNotFoundException` for images that had been pushed successfully.
**Cause:** Docker attached provenance attestations, which turned each push into an image index that ECR basic scanning cannot read.
**Fix:** rebuilt with `--provenance=false` under a new version, because the repositories are immutable and a tag cannot be overwritten.

### Compose volume mounted at the wrong path

**Problem:** the named volume was mounted at `/var/lib/postgresql/data/19/docker`.
**Cause:** from Postgres 18, the image stores data in `/var/lib/postgresql/<major>/docker` and declares `/var/lib/postgresql` as its volume. The data was going into an anonymous volume, not `db-data`.
**Fix:** mount `db-data:/var/lib/postgresql`. The Kubernetes StatefulSet mounts the same path.

### AWS Free plan instance types

**Problem:** `t3.medium` was rejected as not eligible.
**Fix:** `c7i-flex.large` meets kubeadm's minimum of 2 vCPU and 2 GiB and is allowed on the plan.

### Nginx would not start in Kubernetes, but worked in Compose

**Problem:** the 1.1.0 web image moved shared proxy settings into `/etc/nginx/conf.d/proxy-headers.inc`. It worked under Compose, but on the cluster Nginx would have failed with a missing include.
**Cause:** with a read-only root filesystem, the pod mounts an empty `emptyDir` over `/etc/nginx/conf.d` so Nginx can write its rendered config. The mount hides anything the image put there. Compose has no such mount.
**Fix:** the include lives in `/etc/nginx/snippets/`, outside the mounted folder. Caught before the images were pushed, which mattered because ECR tags are immutable.

### ALB recreated too quickly

**Problem:** `70-alb.sh down` followed straight away by `up` failed with `TargetGroupAssociationLimit`.
**Cause:** AWS reports the load balancer as deleted slightly before it releases the target group.
**Fix:** wait until `describe-target-groups` shows no load balancer attached, then run `up` again. It reuses the ALB it already created, because the name is the same.

### Self-signed kubelet certificates and metrics-server

**Problem:** metrics-server cannot verify kubeadm's default self-signed kubelet certificates.
**Fix:** `serverTLSBootstrap: true`, so kubelets request CA-signed serving certificates, approved only when requested by the node itself, rather than disabling verification.

## Cost Control and Teardown

The NAT gateway and the ALB are billed by the hour even when the nodes are stopped, so they exist only during a working session:

```bash
./infra/session.sh up      # NAT gateway, start the nodes, then the ALB
./infra/session.sh down    # ALB, stop the nodes, then the NAT gateway
```

Stopped instances keep their disks, private IPs and cluster state, so the cluster and the database return intact on start. Only storage is billed while they are stopped.

To remove the whole environment, first delete the app's namespace on the control plane so Kubernetes deletes the database volume, then run the teardown script:

```bash
kubectl delete namespace kit-tracker        # on the control plane
./infra/99-teardown.sh                      # workstation; add --include-ecr to delete the images too
```

It deletes everything tagged `Project=kit-tracker` in reverse order of creation: the ALB and target group, instances, leftover CSI volumes, the NAT gateway, the secret, the IAM role, and the VPC with its security groups, subnets, route tables and internet gateway. It asks for confirmation first.

## References

- [Kubernetes: Creating a cluster with kubeadm](https://kubernetes.io/docs/setup/production-environment/tools/kubeadm/create-cluster-kubeadm/)
- [Kubernetes: Configure a kubelet image credential provider](https://kubernetes.io/docs/tasks/administer-cluster/kubelet-credential-provider/)
- [Kubernetes: Horizontal Pod Autoscaling](https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/)
- [Kubernetes: Pod Security Standards](https://kubernetes.io/docs/concepts/security/pod-security-standards/)
- [Kubernetes: Network Policies](https://kubernetes.io/docs/concepts/services-networking/network-policies/)
- [Kubernetes: Encrypting confidential data at rest](https://kubernetes.io/docs/tasks/administer-cluster/encrypt-data/)
- [External Secrets Operator: AWS Secrets Manager](https://external-secrets.io/latest/provider/aws-secrets-manager/)
- [Calico documentation](https://docs.tigera.io/calico/latest/about/)
- [AWS EBS CSI driver](https://github.com/kubernetes-sigs/aws-ebs-csi-driver)
- [AWS cloud provider: ECR credential provider](https://cloud-provider-aws.sigs.k8s.io/credential_provider/)
- [metrics-server](https://github.com/kubernetes-sigs/metrics-server)
- [Docker Official Image: postgres](https://hub.docker.com/_/postgres)
- [Trivy](https://trivy.dev/)

## Contact

[![LinkedIn](https://img.shields.io/badge/LinkedIn-Ayodeji-0A66C2?logo=linkedin&logoColor=white)](https://www.linkedin.com/in/<your-profile>)
