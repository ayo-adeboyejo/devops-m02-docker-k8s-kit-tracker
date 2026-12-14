# Account sign-up, sign-in and session handling
import hashlib
import re
import secrets
from datetime import timedelta

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
from flask import Blueprint, g, jsonify, request
from psycopg import errors as pg

from app.config import Config
from app.db import get_connection
from app.errors import ApiError
from app.validation import get_json, required_str

bp = Blueprint("auth", __name__, url_prefix="/api/auth")

COOKIE = "kt_session"
SESSION_TTL = timedelta(days=Config.SESSION_DAYS)
PASSWORD_MIN = 12
PASSWORD_MAX = 128
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")

hasher = PasswordHasher()
# Verified against when the email is unknown, so both cases take the same time
DUMMY_HASH = hasher.hash(secrets.token_urlsafe(16))

USER_COLUMNS = "id, full_name, email, created_at"


def token_digest(token):
    return hashlib.sha256(token.encode()).digest()


def public_user(row):
    return {"id": row["id"], "full_name": row["full_name"], "email": row["email"]}


def parse_email(data):
    email = required_str(data, "email", 255).lower()
    if not EMAIL_RE.match(email):
        raise ApiError(400, "invalid_field", "Enter a valid email address")
    return email


def parse_password(data):
    password = data.get("password")
    if not isinstance(password, str) or not password:
        raise ApiError(400, "missing_field", "'password' is required")
    if len(password) > PASSWORD_MAX:
        raise ApiError(400, "invalid_field", f"Password must be at most {PASSWORD_MAX} characters")
    return password


def is_https():
    # Nginx passes on the scheme the browser used, including when the ALB terminates TLS
    return request.headers.get("X-Forwarded-Proto", request.scheme) == "https"


def start_session(response, conn, user_id):
    token = secrets.token_urlsafe(32)
    conn.execute(
        "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (%s, %s, now() + %s)",
        (token_digest(token), user_id, SESSION_TTL),
    )
    conn.execute("DELETE FROM sessions WHERE expires_at < now()")
    response.set_cookie(COOKIE, token, max_age=int(SESSION_TTL.total_seconds()),
                        httponly=True, secure=is_https(), samesite="Lax", path="/")
    return response


def current_user():
    token = request.cookies.get(COOKIE)
    if not token:
        return None
    with get_connection() as conn:
        return conn.execute(
            """SELECT u.id, u.full_name, u.email
                FROM sessions s JOIN users u ON u.id = s.user_id
                WHERE s.token_hash = %s AND s.expires_at > now()""",
            (token_digest(token),),
        ).fetchone()


def require_login():
    # Registered as before_request: every /api route except /api/auth needs a session
    if not request.path.startswith("/api/") or request.path.startswith("/api/auth/"):
        return None
    user = current_user()
    if user is None:
        raise ApiError(401, "unauthenticated", "Sign in to continue")
    g.user = user
    return None


@bp.post("/signup")
def signup():
    data = get_json()
    full_name = required_str(data, "full_name", 100)
    email = parse_email(data)
    password = parse_password(data)
    if len(password) < PASSWORD_MIN:
        raise ApiError(400, "weak_password", f"Password must be at least {PASSWORD_MIN} characters")

    password_hash = hasher.hash(password)
    try:
        with get_connection() as conn:
            user = conn.execute(
                f"""INSERT INTO users (full_name, email, password_hash)
                    VALUES (%s, %s, %s) RETURNING {USER_COLUMNS}""",
                (full_name, email, password_hash),
            ).fetchone()
            response = jsonify(public_user(user))
            start_session(response, conn, user["id"])
    except pg.UniqueViolation:
        raise ApiError(409, "email_taken", "An account with that email already exists")
    return response, 201


@bp.post("/login")
def login():
    data = get_json()
    email = parse_email(data)
    password = parse_password(data)
    failed = ApiError(401, "invalid_credentials", "Email or password is incorrect")

    with get_connection() as conn:
        user = conn.execute(
            f"SELECT {USER_COLUMNS}, password_hash FROM users WHERE email = %s", (email,)
        ).fetchone()
        try:
            hasher.verify(user["password_hash"] if user else DUMMY_HASH, password)
        except (VerificationError, InvalidHashError):
            raise failed
        if user is None:
            raise failed

        if hasher.check_needs_rehash(user["password_hash"]):
            conn.execute("UPDATE users SET password_hash = %s WHERE id = %s",
                         (hasher.hash(password), user["id"]))
        response = jsonify(public_user(user))
        start_session(response, conn, user["id"])
    return response


@bp.post("/logout")
def logout():
    token = request.cookies.get(COOKIE)
    if token:
        with get_connection() as conn:
            conn.execute("DELETE FROM sessions WHERE token_hash = %s", (token_digest(token),))
    response = jsonify(status="signed_out")
    response.delete_cookie(COOKIE, path="/", httponly=True, secure=is_https(), samesite="Lax")
    return response


@bp.get("/me")
def me():
    user = current_user()
    if user is None:
        raise ApiError(401, "unauthenticated", "Sign in to continue")
    return jsonify(public_user(user))
