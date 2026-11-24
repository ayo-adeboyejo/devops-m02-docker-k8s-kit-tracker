from flask import Blueprint, jsonify, url_for
from psycopg import errors as pg

from app.db import get_connection
from app.errors import ApiError
from app.validation import get_json, optional_date, required_str

bp = Blueprint("productions", __name__, url_prefix="/api/productions")

COLUMNS = "id, name, start_date, end_date, created_at"


def not_found(production_id):
    return ApiError(404, "not_found", f"Production {production_id} not found")


def parse_production(data):
    name = required_str(data, "name", 100)
    start_date = optional_date(data, "start_date")
    end_date = optional_date(data, "end_date")
    if start_date and end_date and end_date < start_date:
        raise ApiError(400, "invalid_dates", "'end_date' cannot be before 'start_date'")
    return name, start_date, end_date


@bp.get("")
def list_productions():
    with get_connection() as conn:
        rows = conn.execute(f"SELECT {COLUMNS} FROM productions ORDER BY name").fetchall()
    return jsonify(rows)


@bp.get("/<int:production_id>")
def get_production(production_id):
    with get_connection() as conn:
        row = conn.execute(
            f"SELECT {COLUMNS} FROM productions WHERE id = %s", (production_id,)
        ).fetchone()
    if row is None:
        raise not_found(production_id)
    return jsonify(row)


@bp.post("")
def create_production():
    name, start_date, end_date = parse_production(get_json())
    try:
        with get_connection() as conn:
            row = conn.execute(
                f"""INSERT INTO productions (name, start_date, end_date)
                    VALUES (%s, %s, %s)
                    RETURNING {COLUMNS}""",
                (name, start_date, end_date),
            ).fetchone()
    except pg.UniqueViolation:
        raise ApiError(409, "duplicate_name", f"A production named '{name}' already exists")
    location = url_for("productions.get_production", production_id=row["id"])
    return jsonify(row), 201, {"Location": location}


@bp.put("/<int:production_id>")
def update_production(production_id):
    name, start_date, end_date = parse_production(get_json())
    try:
        with get_connection() as conn:
            row = conn.execute(
                f"""UPDATE productions
                    SET name = %s, start_date = %s, end_date = %s
                    WHERE id = %s
                    RETURNING {COLUMNS}""",
                (name, start_date, end_date, production_id),
            ).fetchone()
    except pg.UniqueViolation:
        raise ApiError(409, "duplicate_name", f"A production named '{name}' already exists")
    if row is None:
        raise not_found(production_id)
    return jsonify(row)


@bp.delete("/<int:production_id>")
def delete_production(production_id):
    try:
        with get_connection() as conn:
            deleted = conn.execute(
                "DELETE FROM productions WHERE id = %s", (production_id,)
            ).rowcount
    except pg.ForeignKeyViolation:
        raise ApiError(409, "production_in_use",
                       f"Production {production_id} has checkout history and cannot be deleted")
    if deleted == 0:
        raise not_found(production_id)
    return "", 204