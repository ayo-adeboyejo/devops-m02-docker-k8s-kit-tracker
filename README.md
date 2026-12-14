# Kit Tracker: Containerised Three-Tier App on Self-Managed Kubernetes (AWS)

![Docker](https://img.shields.io/badge/Docker-2496ED?logo=docker&logoColor=white)
![Kubernetes](https://img.shields.io/badge/Kubernetes-v1.36-326CE5?logo=kubernetes&logoColor=white)
![AWS](https://img.shields.io/badge/AWS-EC2%20%7C%20ECR%20%7C%20ALB%20%7C%20EBS-FF9900?logo=amazonwebservices&logoColor=white)
![Calico](https://img.shields.io/badge/Calico-v3.32-FB8C00)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-19-4169E1?logo=postgresql&logoColor=white)
![Python](https://img.shields.io/badge/Python-3.13-3776AB?logo=python&logoColor=white)
![Flask](https://img.shields.io/badge/Flask-000000?logo=flask&logoColor=white)
![Nginx](https://img.shields.io/badge/Nginx-009639?logo=nginx&logoColor=white)
![Trivy](https://img.shields.io/badge/Trivy-1904DA?logo=aquasecurity&logoColor=white)

Kit Tracker is a three-tier CRUD application for tracking production kit: what equipment exists, who has it, and when it was checked out and returned. It is built with Flask, PostgreSQL and Nginx, containerised with hardened multi-stage images, run locally with Docker Compose, and deployed to a Kubernetes cluster that I built with kubeadm on AWS EC2, behind an Application Load Balancer.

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
- **AWS foundations:** VPC, subnets, routing, security groups, IAM roles, IMDSv2 and Session Manager access with no SSH.
- **Self-managed Kubernetes:** kubeadm, containerd, Calico VXLAN networking and the ECR credential provider.
- **Kubernetes workloads:** StatefulSet with persistent EBS storage, Deployments with probes, Services, ConfigMaps, Secrets and Pod Security.
- **Production patterns:** Application Load Balancer, HorizontalPodAutoscaler and infrastructure provisioning captured as scripts.

> The focus of this project is the platform: how the application is built, shipped, run and exposed. The application itself is deliberately simple.

## Architecture

```mermaid
flowchart LR
    user([Browser]) -->|HTTP :80| alb[Application Load Balancer<br/>public subnets 2a + 2b]
    subgraph vpc[VPC 10.0.0.0/16, eu-west-2]
      alb -->|NodePort 30080<br/>ALB security group only| workers
      subgraph cluster[kubeadm cluster, Kubernetes v1.36, Calico VXLAN]
        cp[Control plane<br/>API server, etcd, scheduler]
        subgraph workers[Workers 1 and 2]
          web[web<br/>Nginx, 2-4 pods, HPA]
          api[api<br/>Flask + Gunicorn, 2-6 pods, HPA]
          db[(postgres-0<br/>StatefulSet)]
        end
        web -->|/api, /readyz| api
        api -->|5432| db
      end
    end
    db --- ebs[(EBS gp3<br/>encrypted, 5 GiB)]
    workers -. pull images via node IAM role .-> ecr[(Amazon ECR)]
    admin([Operator]) -. Session Manager, no SSH .-> cp
```

| Layer | Component | Kubernetes object | Exposure |
|---|---|---|---|
| Entry point | Application Load Balancer | (AWS, outside the cluster) | Port 80, restricted to one IP |
| Frontend | Nginx: static files and reverse proxy | Deployment `web`, Service `web` (NodePort 30080) | Only from the ALB security group |
| Backend | Flask REST API under Gunicorn | Deployment `api`, Service `api` (ClusterIP) | Internal only |
| Data | PostgreSQL 19 | StatefulSet `postgres`, headless Service, PVC | Internal only |

## Tech Stack

| Area | Tools |
|---|---|
| Application | Python 3.13, Flask, Gunicorn, PostgreSQL 19, Nginx (unprivileged, Alpine) |
| Containers | Docker, multi-stage builds, Docker Compose |
| Security | Trivy (SCA), Bandit (SAST), ECR scan on push, Pod Security admission |
| Registry | Amazon ECR (immutable tags, lifecycle policy) |
| Cloud | AWS EC2 (`c7i-flex.large`), VPC, IAM, Systems Manager, EBS, Elastic Load Balancing |
| Kubernetes | kubeadm v1.36, containerd 2.2, Calico v3.32 (VXLAN), AWS EBS CSI driver, metrics-server, ECR credential provider |
| Provisioning | AWS CLI scripts (`infra/`), node and cluster scripts (`cluster/`), `k8s/deploy.sh` |

## Repository Structure

```
.
├── backend/                  Flask API and its Dockerfile
├── frontend/                 Static UI, Nginx config template and Dockerfile
├── db/init.sql               Schema and seed data
├── compose.yaml              Local three-tier stack
├── .env.example              Template for local and cluster settings (.env is never committed)
├── infra/                    AWS provisioning, run from a workstation with the AWS CLI
│   ├── 00-env.sh             Shared settings; resource IDs are saved outside the repo
│   ├── 10-ecr.sh             ECR repositories
│   ├── 20-network.sh         VPC, subnets, internet gateway, routing
│   ├── 30-security-groups.sh Node and ALB security groups
│   ├── 40-iam.sh             Node IAM role and instance profile
│   ├── 50-instances.sh       Control plane and workers
│   ├── 60-target-group.sh    ALB target group (workers on the NodePort)
│   ├── 70-alb.sh             ALB up | down | status
│   ├── ecr-lifecycle.json
│   └── node-trust-policy.json
├── cluster/                  Run on the nodes
│   ├── node-bootstrap.sh     Kernel settings, containerd, Kubernetes packages, ECR credential provider
│   ├── control-plane-init.sh kubeadm init and cluster add-ons
│   ├── calico-installation.yaml
│   └── approve-kubelet-csrs.sh
└── k8s/                      Application manifests
    ├── 00-namespace.yaml
    ├── 01-storageclass.yaml
    ├── 02-config.yaml
    ├── 10-postgres.yaml
    ├── 20-api.yaml
    ├── 30-web.yaml
    ├── 40-hpa.yaml
    ├── deploy.sh
    └── examples/secret.example.yaml
```

## The Application

- **Frontend:** a static HTML, CSS and JavaScript interface served by Nginx. Nginx also proxies `/api/*` and `/readyz` to the backend, so the browser only ever talks to one origin.
- **Backend:** a Flask REST API with CRUD endpoints for kit, crew and checkouts, plus two health endpoints:
  - `/healthz` (liveness): the process is running. It does not touch the database.
  - `/readyz` (readiness): the database is reachable. It returns `503` when it is not.
- **Database:** PostgreSQL, initialised by `db/init.sql` on first start.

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
- Security headers, `server_tokens off`, gzip, and an `/nginx-health` endpoint for probes and the load balancer.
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
| Configuration | Pod security settings | Pod Security admission: `baseline` enforced, `restricted` reported as warnings |

A clean image scan does not mean a secure application: Trivy reads package versions, not the code or the runtime configuration, which is why the layers above are combined.

```bash
trivy image --severity HIGH,CRITICAL kit-tracker-api:1.0.2
trivy image --severity HIGH,CRITICAL kit-tracker-web:1.0.2
```

## Running Locally with Docker Compose

```bash
cp .env.example .env          # then set a real POSTGRES_PASSWORD
docker compose up -d --build
docker compose ps             # all three services should be healthy
```

Open <http://localhost:8080>.

- **Start-up order:** every service has a healthcheck, and `depends_on: condition: service_healthy` starts the API only once Postgres accepts connections, and Nginx only once the API is ready.
- **Secrets:** read from `.env`, which Git ignores. Required values use `${VAR:?}`, so Compose fails fast if one is missing.
- **Networks:** the database sits on an `internal` network with no route out. Only Nginx publishes a port.
- **Persistence:** the named volume `db-data` is mounted at `/var/lib/postgresql`, the data root for Postgres 18 and later.

```bash
docker compose down        # keeps the data
docker compose down -v     # deletes the data volume too
```

## Publishing Images to Amazon ECR

Repositories are private, with **immutable tags**, scan on push, AES-256 encryption and a lifecycle policy that keeps the newest 10 images (`infra/10-ecr.sh`).

```bash
export ACCOUNT_ID=<aws-account-id>
REGISTRY=$ACCOUNT_ID.dkr.ecr.eu-west-2.amazonaws.com
VERSION=1.0.2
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

All resources are created with the AWS CLI by the numbered scripts in `infra/`, run once and in order from a workstation. Resource IDs are saved to `~/.kit-tracker-ids`, outside the repository.

```bash
export MY_IP=<your-public-ip>
./infra/10-ecr.sh
./infra/20-network.sh
./infra/30-security-groups.sh
./infra/40-iam.sh
./infra/50-instances.sh
./infra/60-target-group.sh
```

| Resource | Design |
|---|---|
| VPC | `10.0.0.0/16` in `eu-west-2`, DNS hostnames enabled |
| Subnets | Public `10.0.1.0/24` (2a) for the nodes; public `10.0.2.0/24` (2b) so the ALB spans two AZs |
| Nodes | 3 × `c7i-flex.large` (2 vCPU, 4 GiB), Ubuntu 24.04, 20 GiB encrypted gp3 |
| Node security group | 6443, 10250, UDP 4789, 5473 open **only between nodes** (the group references itself); 30080 **only from the ALB**; port 22 never opened |
| IAM node role | `AmazonSSMManagedInstanceCore`, `AmazonEC2ContainerRegistryReadOnly`, `AmazonEBSCSIDriverPolicy`; no keys stored on the nodes |
| Instance metadata | IMDSv2 enforced (blocks SSRF credential theft); hop limit 2 so pods such as the EBS CSI driver can reach it |
| Access | AWS Systems Manager Session Manager, with IAM-controlled, audited sessions and no inbound ports |
| Address plan | VPC `10.0.0.0/16`, pods `192.168.0.0/16`, Services `10.96.0.0/12`, none overlapping |

## Kubernetes Cluster Setup

Clone this repository on each node, then:

```bash
# Every node
sudo ./cluster/node-bootstrap.sh <k8s-control-plane | k8s-worker-1 | k8s-worker-2>

# Control plane
./cluster/control-plane-init.sh      # prints the join command

# Each worker
sudo kubeadm join <control-plane-ip>:6443 --token <token> --discovery-token-ca-cert-hash sha256:<hash>

# Control plane, after the workers join
./cluster/approve-kubelet-csrs.sh
kubectl get nodes                    # all Ready
```

| Component | Why it is needed |
|---|---|
| containerd with `SystemdCgroup = true` | The container runtime. It and the kubelet must use the same cgroup driver, or pods become unstable. |
| Calico, VXLAN on all traffic | Pod networking. EC2's source/destination check drops unencapsulated pod traffic, and all nodes share one subnet, so Calico's default cross-subnet mode would not encapsulate. |
| ECR credential provider | On kubeadm, the kubelet cannot use the node's IAM role for ECR by itself. This plugin exchanges the role for short-lived ECR tokens; nothing is stored on disk. |
| AWS EBS CSI driver + `ebs-gp3` StorageClass | Creates and attaches encrypted EBS volumes for PersistentVolumeClaims. `WaitForFirstConsumer` keeps each volume in the same AZ as its pod. |
| metrics-server, with `serverTLSBootstrap` | Supplies CPU and memory metrics for `kubectl top` and the HPA. Kubelets use CA-signed serving certificates, so metrics-server verifies them properly instead of using `--kubelet-insecure-tls`. |

## Deploying to Kubernetes

On the control plane, from the repository root:

```bash
cp .env.example .env && chmod 600 .env    # set a real POSTGRES_PASSWORD
export ACCOUNT_ID=<aws-account-id>
./k8s/deploy.sh
```

`deploy.sh` is safe to re-run. It:

1. Applies the namespace and StorageClass.
2. Creates the `db-credentials` Secret from `.env` and the `db-init` ConfigMap from `db/init.sql`.
3. Renders `${ACCOUNT_ID}` into the image addresses with `envsubst` (only that variable), so the account ID is never committed, and applies the manifests.
4. Waits for Postgres, the API and the frontend to finish rolling out.

| Manifest | Contents | Key decisions |
|---|---|---|
| `10-postgres.yaml` | StatefulSet, headless Service, `volumeClaimTemplate` (5 GiB) | Stable identity (`postgres-0`) and its own disk; startup probe allows time for `init.sql`; data mounted at `/var/lib/postgresql` |
| `20-api.yaml` | Deployment, ClusterIP Service | Readiness on `/readyz`, liveness on `/healthz`; non-root, no privilege escalation, all capabilities dropped; spread across workers |
| `30-web.yaml` | Deployment, NodePort Service (30080) | Probes on `/nginx-health`; same security context; spread across workers |
| `40-hpa.yaml` | HPAs for `api` (2–6) and `web` (2–4) | Target 70% of CPU request; 2-minute scale-down stabilisation |

**Resources:** every container sets CPU and memory requests and a memory limit. Memory is capped because running out of memory kills a container. CPU limits are left off because they throttle the app without protecting anything.

## Configuration and Secrets

| Setting | Compose | Kubernetes | Committed? |
|---|---|---|---|
| Database name, user, password | `.env` | Secret `db-credentials`, created from `.env` | **No**; `.env.example` and `k8s/examples/secret.example.yaml` show the shape only |
| `DB_HOST`, `API_UPSTREAM` | `compose.yaml` | ConfigMap `app-config` | Yes (not sensitive) |
| Schema and seed data | bind-mounted `db/init.sql` | ConfigMap `db-init`, generated from the same file | Yes |
| AWS account ID | n/a | Substituted at deploy time | **No** |
| AWS credentials | n/a | None needed: nodes use an IAM role | **No** |

Kubernetes Secrets are only base64-encoded at rest by default. In production they would come from AWS Secrets Manager (for example through the External Secrets Operator), with etcd encryption at rest enabled.

## Exposing the App: ALB in front of the NodePort

A Service of `type: LoadBalancer` stays `<pending>` on this cluster, because a kubeadm cluster has no cloud controller to create the load balancer. The ALB is therefore created explicitly, which is exactly what that controller would automate:

```bash
./infra/70-alb.sh up       # create the ALB and listener, then show target health and the URL
./infra/70-alb.sh status
./infra/70-alb.sh down     # the ALB is billed hourly, so delete it after each session
```

- The ALB spans two AZs and forwards port 80 to the workers' NodePort 30080.
- Health checks on `/nginx-health` remove an unhealthy node from rotation within about 20 seconds.
- The node security group accepts 30080 **only from the ALB's security group**, so the nodes are not reachable from the internet.
- Inside the cluster, kube-proxy spreads each connection evenly across ready `web` pods on any node (`externalTrafficPolicy: Cluster`).

## Autoscaling

`metrics-server` reports pod CPU. Every 15 seconds each HPA compares average usage with the pods' CPU **request** and adjusts the replica count to stay near 70%. The Deployments do not set `replicas`, so redeploying never overrides the HPA.

```bash
kubectl -n kit-tracker run load --image=busybox:1.37 --restart=Never -- \
  sh -c 'while true; do wget -q -O /dev/null http://api:5000/api/kit; done'
kubectl -n kit-tracker get hpa api -w        # replicas rise above 2
kubectl -n kit-tracker delete pod load       # scales back to 2 after about 2 minutes
```

## Verification

| Test | Command or action | Expected result |
|---|---|---|
| Cluster health | `kubectl get nodes` | 3 nodes `Ready` |
| Cross-node pod networking | ping between pods pinned to different workers | 0% packet loss over VXLAN |
| Cluster DNS | `nslookup kubernetes.default.svc.cluster.local` from a pod | Resolves to `10.96.0.1` |
| ECR pulls | Pod using an ECR image on each worker | `Running` with no stored credentials |
| Persistent storage | Test PVC and pod | `Bound`, data written and read |
| End to end | Browser via the ALB URL | CRUD works |
| Self-healing | `kubectl -n kit-tracker delete pod -l app=api` | Replacements created within seconds |
| Persistence | `kubectl -n kit-tracker delete pod postgres-0` | Same pod name and volume return; data intact |
| Autoscaling | Load test above | HPA scales `api` out and back in |
| Load balancer failover | Scale `web` to 0, then back to 2 | Targets go unhealthy (503), then recover |
| Nodes not exposed | `http://<node-public-ip>:30080` | Times out |

## Production Gaps

This environment is built to learn and demonstrate the moving parts at low cost. A production deployment would change the following:

| Area | Here | Production |
|---|---|---|
| Network | Nodes in a public subnet in one AZ | Nodes in **private subnets across three AZs**, outbound through a NAT gateway per AZ; only the ALB in public subnets |
| Control plane | Single control-plane node | Three control-plane nodes (stacked etcd), or a managed control plane (EKS) |
| Traffic | HTTP on port 80, restricted to one IP | HTTPS on 443 with an ACM certificate, a Route 53 domain, optionally AWS WAF; a Gateway API controller for in-cluster routing |
| Database | Postgres StatefulSet on one EBS volume. An EBS volume lives in one AZ, so the database cannot move if that AZ fails. | Amazon RDS Multi-AZ, with automated backups and failover |
| Secrets | Kubernetes Secret created from `.env` | AWS Secrets Manager with the External Secrets Operator, etcd encryption at rest |
| Network policy | Pods can reach each other freely | NetworkPolicies: only `web` → `api` → `postgres` |
| Pod security | `baseline` enforced | `restricted` enforced; read-only root filesystems |
| Provisioning | Ordered AWS CLI and shell scripts | Terraform for AWS, with remote state; GitOps (Argo CD) for the manifests |
| Delivery | Images built and pushed by hand | CI/CD pipeline: test, scan, build, push, deploy |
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

### Self-signed kubelet certificates and metrics-server

**Problem:** metrics-server cannot verify kubeadm's default self-signed kubelet certificates.
**Fix:** `serverTLSBootstrap: true`, so kubelets request CA-signed serving certificates, approved only when requested by the node itself, rather than disabling verification.

## Cost Control and Teardown

At the end of each session:

```bash
./infra/70-alb.sh down
aws ec2 stop-instances --instance-ids "$CP_ID" "$W1_ID" "$W2_ID"
```

Stopped instances keep their disks, private IPs and cluster state, so the cluster and the database return intact on start. Only storage is billed while they are stopped.

To remove the whole environment, delete in reverse order of creation: the ALB, the target group, the instances, the IAM role and instance profile, the security groups, the subnets, route table, internet gateway and VPC, and finally the ECR repositories.

## References

- [Kubernetes: Creating a cluster with kubeadm](https://kubernetes.io/docs/setup/production-environment/tools/kubeadm/create-cluster-kubeadm/)
- [Kubernetes: Configure a kubelet image credential provider](https://kubernetes.io/docs/tasks/administer-cluster/kubelet-credential-provider/)
- [Kubernetes: Horizontal Pod Autoscaling](https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/)
- [Kubernetes: Pod Security Standards](https://kubernetes.io/docs/concepts/security/pod-security-standards/)
- [Calico documentation](https://docs.tigera.io/calico/latest/about/)
- [AWS EBS CSI driver](https://github.com/kubernetes-sigs/aws-ebs-csi-driver)
- [AWS cloud provider: ECR credential provider](https://cloud-provider-aws.sigs.k8s.io/credential_provider/)
- [metrics-server](https://github.com/kubernetes-sigs/metrics-server)
- [Docker Official Image: postgres](https://hub.docker.com/_/postgres)
- [Trivy](https://trivy.dev/)

## Contact

[![LinkedIn](https://img.shields.io/badge/LinkedIn-Ayodeji-0A66C2?logo=linkedin&logoColor=white)](https://www.linkedin.com/in/<your-profile>)