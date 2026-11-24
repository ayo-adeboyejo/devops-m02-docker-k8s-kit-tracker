from flask import Blueprint, jsonify, url_for
from psycopg import errors as pg

from app.db import get_connection
from app.errors import ApiError
from app.validation import (get_json, optional_date, optional_str, query_bool,
                            query_id, required_id)

bp = Blueprint("checkouts", __name__, url_prefix="/api/checkouts")

# Joins add readable names so the frontend does not need extra lookups
SELECT_CHECKOUTS = """
    SELECT c.id,
           c.kit_id, k.asset_tag, k.name AS kit_name,
           c.crew_id, cr.full_name AS crew_name,
           c.production_id, p.name AS production_name,
           c.checked_out_at, c.due_back, c.returned_at, c.return_notes
    FROM checkouts c
    JOIN kit k          ON k.id = c.kit_id
    JOIN crew cr        ON cr.id = c.crew_id
    JOIN productions p  ON p.id = c.production_id
"""


def not_found(checkout_id):
    return ApiError(404, "not_found", f"Checkout {checkout_id} not found")


def fetch_checkout(conn, checkout_id):
    return conn.execute(SELECT_CHECKOUTS + " WHERE c.id = %s", (checkout_id,)).fetchone()


@bp.get("")
def list_checkouts():
    filters = {
        "c.kit_id": query_id("kit_id"),
        "c.crew_id": query_id("crew_id"),
        "c.production_id": query_id("production_id"),
    }
    is_open = query_bool("open")

    where, params = [], []
    for column, value in filters.items():
        if value is not None:
            where.append(f"{column} = %s")
            params.append(value)
    if is_open is True:
        where.append("c.returned_at IS NULL")
    elif is_open is False:
        where.append("c.returned_at IS NOT NULL")
    where_sql = f" WHERE {' AND '.join(where)}" if where else ""

    with get_connection() as conn:
        rows = conn.execute(
            SELECT_CHECKOUTS + where_sql + " ORDER BY c.checked_out_at DESC", params
        ).fetchall()
    return jsonify(rows)


@bp.get("/<int:checkout_id>")
def get_checkout(checkout_id):
    with get_connection() as conn:
        row = fetch_checkout(conn, checkout_id)
    if row is None:
        raise not_found(checkout_id)
    return jsonify(row)


@bp.post("")
def create_checkout():
    data = get_json()
    kit_id = required_id(data, "kit_id")
    crew_id = required_id(data, "crew_id")
    production_id = required_id(data, "production_id")
    due_back = optional_date(data, "due_back")

    try:
        with get_connection() as conn:
            kit = conn.execute(
                "SELECT asset_tag, status FROM kit WHERE id = %s FOR UPDATE", (kit_id,)
            ).fetchone()
            if kit is None:
                raise ApiError(404, "kit_not_found", f"Kit item {kit_id} not found")
            if kit["status"] != "available":
                raise ApiError(409, "kit_unavailable",
                               f"Kit item {kit['asset_tag']} is {kit['status'].replace('_', ' ')}")

            crew = conn.execute("SELECT active FROM crew WHERE id = %s", (crew_id,)).fetchone()
            if crew is None:
                raise ApiError(404, "crew_not_found", f"Crew member {crew_id} not found")
            if not crew["active"]:
                raise ApiError(409, "crew_inactive", f"Crew member {crew_id} is inactive")

            production = conn.execute(
                "SELECT 1 FROM productions WHERE id = %s", (production_id,)
            ).fetchone()
            if production is None:
                raise ApiError(404, "production_not_found", f"Production {production_id} not found")

            # Checkout row and kit status change in the same transaction
            checkout_id = conn.execute(
                """INSERT INTO checkouts (kit_id, crew_id, production_id, due_back)
                   VALUES (%s, %s, %s, %s)
                   RETURNING id""",
                (kit_id, crew_id, production_id, due_back),
            ).fetchone()["id"]
            conn.execute(
                "UPDATE kit SET status = 'checked_out', updated_at = now() WHERE id = %s",
                (kit_id,),
            )
            row = fetch_checkout(conn, checkout_id)
    except pg.UniqueViolation:
        # Safety net: the one-open-checkout index caught a simultaneous checkout
        raise ApiError(409, "kit_unavailable", f"Kit item {kit_id} is already checked out")

    location = url_for("checkouts.get_checkout", checkout_id=checkout_id)
    return jsonify(row), 201, {"Location": location}


@bp.post("/<int:checkout_id>/return")
def return_checkout(checkout_id):
    data = get_json(optional=True)
    return_notes = optional_str(data, "return_notes", 2000)

    with get_connection() as conn:
        checkout = conn.execute(
            "SELECT kit_id, returned_at FROM checkouts WHERE id = %s FOR UPDATE", (checkout_id,)
        ).fetchone()
        if checkout is None:
            raise not_found(checkout_id)
        if checkout["returned_at"] is not None:
            raise ApiError(409, "already_returned", f"Checkout {checkout_id} has already been returned")

        conn.execute(
            "UPDATE checkouts SET returned_at = now(), return_notes = %s WHERE id = %s",
            (return_notes, checkout_id),
        )
        conn.execute(
            """UPDATE kit SET status = 'available', updated_at = now()
               WHERE id = %s AND status = 'checked_out'""",
            (checkout["kit_id"],),
        )
        row = fetch_checkout(conn, checkout_id)
    return jsonify(row)