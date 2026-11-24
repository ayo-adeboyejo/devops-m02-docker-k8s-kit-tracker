import logging

import psycopg
from flask import jsonify
from psycopg import errors as pg
from psycopg_pool import PoolTimeout
from werkzeug.exceptions import HTTPException

log = logging.getLogger(__name__)


class ApiError(Exception):
    def __init__(self, status, code, message):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


def error_response(status, code, message):
    return jsonify(error=message, code=code), status


def register_error_handlers(app):
    @app.errorhandler(ApiError)
    def handle_api_error(e):
        return error_response(e.status, e.code, e.message)

    # Fallbacks for database rule violations not handled in a route
    @app.errorhandler(pg.UniqueViolation)
    def handle_unique(e):
        return error_response(409, "duplicate", "A record with that value already exists")

    @app.errorhandler(pg.ForeignKeyViolation)
    def handle_foreign_key(e):
        return error_response(409, "reference_conflict",
                              "The request conflicts with related records")

    @app.errorhandler(pg.CheckViolation)
    def handle_check(e):
        return error_response(400, "invalid_value", "A value is not allowed")

    @app.errorhandler(PoolTimeout)
    @app.errorhandler(psycopg.OperationalError)
    def handle_db_unavailable(e):
        log.warning("Database unavailable: %s", e)
        return error_response(503, "db_unavailable", "Database is not reachable")

    # Flask's own errors (404 unknown path, 405 wrong method) in our JSON shape
    @app.errorhandler(HTTPException)
    def handle_http(e):
        return error_response(e.code, e.name.lower().replace(" ", "_"), e.description)

    @app.errorhandler(Exception)
    def handle_unexpected(e):
        log.exception("Unhandled error")
        return error_response(500, "internal_error", "Something went wrong")