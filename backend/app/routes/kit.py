from flask import Blueprint, jsonify, request, url_for
from psycopg import errors as pg

from app.db import get_connection
from app.errors import ApiError
from app.validation import get_json, optional_choice, optional_str, required_str

bp = Blueprint("kit", __name__, url_prefix="/api/kit")

COLUMNS = ("id, asset_tag, serial_number, name, category, status, notes, "
           "created_at, updated_at")

CATEGORIES = ("camera", "audio", "lighting", "computing", "comms", "other")
STATUSES = ("available", "checked_out", "in_repair", "retired")
# checked_out is only set by the checkout endpoints, never directly
SETTABLE_STATUSES = ("available", "in_repair", "retired")


def not_found(kit_id):
    return ApiError(404, "not_found", f"Kit item {kit_id} not found")


def duplicate(e, asset_tag, serial_number):
    if e.diag.constraint_name == "kit_serial_number_key":
        return ApiError(409, "duplicate_serial", f"Serial number '{serial_number}' is already registered")
    return ApiError(409, "duplicate_asset_tag", f"Asset tag '{asset_tag}' is already in use")


def parse_kit(data):
    asset_tag = required_str(data, "asset_tag", 20).upper()
    serial_number = optional_str(data, "serial_number", 100)
    name = required_str(data, "name", 100)
    category = required_str(data, "category", 30).lower()
    optional_choice(category, "category", CATEGORIES)
    notes = optional_str(data, "notes", 2000)
    status = optional_choice(data.get("status"), "status", SETTABLE_STATUSES)
    return asset_tag, serial_number, name, category, notes, status


@bp.get("")
def list_kit():
    status = optional_choice(request.args.get("status"), "status", STATUSES)
    category = optional_choice(request.args.get("category"), "category", CATEGORIES)

    where, params = [], []
    if status:
        where.append("status = %s")
        params.append(status)
    if category:
        where.append("category = %s")
        params.append(category)
    where_sql = f"WHERE {' AND '.join(where)}" if where else ""

    with get_connection() as conn:
        rows = conn.execute(
            f"SELECT {COLUMNS} FROM kit {where_sql} ORDER BY asset_tag", params
        ).fetchall()
    return jsonify(rows)


@bp.get("/<int:kit_id>")
def get_kit(kit_id):
    with get_connection() as conn:
        row = conn.execute(f"SELECT {COLUMNS} FROM kit WHERE id = %s", (kit_id,)).fetchone()
    if row is None:
        raise not_found(kit_id)
    return jsonify(row)


@bp.post("")
def create_kit():
    asset_tag, serial_number, name, category, notes, status = parse_kit(get_json())
    if status == "retired":
        raise ApiError(400, "invalid_field", "New kit cannot be created as 'retired'")
    try:
        with get_connection() as conn:
            row = conn.execute(
                f"""INSERT INTO kit (asset_tag, serial_number, name, category, notes, status)
                    VALUES (%s, %s, %s, %s, %s, COALESCE(%s, 'available'))
                    RETURNING {COLUMNS}""",
                (asset_tag, serial_number, name, category, notes, status),
            ).fetchone()
    except pg.UniqueViolation as e:
        raise duplicate(e, asset_tag, serial_number)
    location = url_for("kit.get_kit", kit_id=row["id"])
    return jsonify(row), 201, {"Location": location}


@bp.put("/<int:kit_id>")
def update_kit(kit_id):
    asset_tag, serial_number, name, category, notes, status = parse_kit(get_json())
    try:
        with get_connection() as conn:
            # FOR UPDATE locks the row so a checkout cannot change it mid-update
            current = conn.execute(
                "SELECT status FROM kit WHERE id = %s FOR UPDATE", (kit_id,)
            ).fetchone()
            if current is None:
                raise not_found(kit_id)
            if current["status"] == "checked_out" and status not in (None, "checked_out"):
                raise ApiError(409, "kit_checked_out",
                               "Status cannot be changed while the item is checked out; return it first")
            row = conn.execute(
                f"""UPDATE kit
                    SET asset_tag = %s, serial_number = %s, name = %s, category = %s,
                        notes = %s, status = COALESCE(%s, status), updated_at = now()
                    WHERE id = %s
                    RETURNING {COLUMNS}""",
                (asset_tag, serial_number, name, category, notes, status, kit_id),
            ).fetchone()
    except pg.UniqueViolation as e:
        raise duplicate(e, asset_tag, serial_number)
    return jsonify(row)


@bp.delete("/<int:kit_id>")
def retire_kit(kit_id):
    with get_connection() as conn:
        current = conn.execute(
            "SELECT status FROM kit WHERE id = %s FOR UPDATE", (kit_id,)
        ).fetchone()
        if current is None:
            raise not_found(kit_id)
        if current["status"] == "checked_out":
            raise ApiError(409, "kit_checked_out", "Item is checked out; return it before retiring")
        row = conn.execute(
            f"""UPDATE kit SET status = 'retired', updated_at = now()
                WHERE id = %s
                RETURNING {COLUMNS}""",
            (kit_id,),
        ).fetchone()
    return jsonify(row)