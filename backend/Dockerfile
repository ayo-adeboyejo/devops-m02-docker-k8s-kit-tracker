# ---------- Stage 1: build the Python environment ----------
FROM python:3.13-slim AS builder

ENV PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

RUN python -m venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"

# Dependencies first: this layer is reused until requirements.txt changes
COPY requirements.txt .
RUN pip install -r requirements.txt \
 && pip uninstall -y pip


# ---------- Stage 2: the runtime image ----------
FROM python:3.13-slim

LABEL org.opencontainers.image.title="kit-tracker-api" \
      org.opencontainers.image.description="Kit Tracker REST API (Flask + Gunicorn)"

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PATH="/opt/venv/bin:$PATH"

RUN apt-get update \
 && apt-get upgrade -y \
 && rm -rf /var/lib/apt/lists/*    

# pip is only needed to build; removing it removes its bundled libraries
# (urllib3, msgpack, pkg_resources) and their vulnerabilities
RUN python -m pip uninstall -y pip \
 && groupadd --system --gid 10001 app \
 && useradd --system --uid 10001 --gid app --no-create-home app

COPY --from=builder /opt/venv /opt/venv

WORKDIR /app
COPY --chown=app:app wsgi.py .
COPY --chown=app:app app/ ./app/

USER app

EXPOSE 5000

CMD ["gunicorn", "--bind", "0.0.0.0:5000", "--workers", "2", "--access-logfile", "-", "wsgi:app"]