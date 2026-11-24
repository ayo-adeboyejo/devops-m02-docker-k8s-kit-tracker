from flask import Blueprint, jsonify, url_for
from psycopg import errors as pg

from app.db import get_connection
from app.errors import ApiError
from app.validation import get_json, optional_bool, optional_str, required_str

bp = Blueprint("crew", __name__, url_prefix="/api/crew")

COLUMNS = "id, full_name, role, email, active, created_at"


def not_found(crew_id):
    return ApiError(404, "not_found", f"Crew member {crew_id} not found")


def duplicate_email(email):
    return ApiError(409, "duplicate_email", f"A crew member with email '{email}' already exists")


def parse_crew(data):
    full_name = required_str(data, "full_name", 100)
    role = optional_str(data, "role", 50)
    email = optional_str(data, "email", 255)
    return full_name, role, email


@bp.get("")
def list_crew():
    with get_connection() as conn:
        rows = conn.execute(f"SELECT {COLUMNS} FROM crew ORDER BY full_name").fetchall()
    return jsonify(rows)


@bp.get("/<int:crew_id>")
def get_crew(crew_id):
    with get_connection() as conn:
        row = conn.execute(f"SELECT {COLUMNS} FROM crew WHERE id = %s", (crew_id,)).fetchone()
    if row is None:
        raise not_found(crew_id)
    return jsonify(row)


@bp.post("")
def create_crew():
    full_name, role, email = parse_crew(get_json())
    try:
        with get_connection() as conn:
            row = conn.execute(
                f"""INSERT INTO crew (full_name, role, email)
                    VALUES (%s, %s, %s)
                    RETURNING {COLUMNS}""",
                (full_name, role, email),
            ).fetchone()
    except pg.UniqueViolation:
        raise duplicate_email(email)
    location = url_for("crew.get_crew", crew_id=row["id"])
    return jsonify(row), 201, {"Location": location}


@bp.put("/<int:crew_id>")
def update_crew(crew_id):
    data = get_json()
    full_name, role, email = parse_crew(data)
    active = optional_bool(data, "active")
    try:
        with get_connection() as conn:
            # COALESCE keeps the current value when "active" is not sent
            row = conn.execute(
                f"""UPDATE crew
                    SET full_name = %s, role = %s, email = %s,
                        active = COALESCE(%s, active)
                    WHERE id = %s
                    RETURNING {COLUMNS}""",
                (full_name, role, email, active, crew_id),
            ).fetchone()
    except pg.UniqueViolation:
        raise duplicate_email(email)
    if row is None:
        raise not_found(crew_id)
    return jsonify(row)


@bp.delete("/<int:crew_id>")
def deactivate_crew(crew_id):
    with get_connection() as conn:
        row = conn.execute(
            f"""UPDATE crew SET active = false
                WHERE id = %s
                RETURNING {COLUMNS}""",
            (crew_id,),
        ).fetchone()
    if row is None:
        raise not_found(crew_id)
    return jsonify(row)