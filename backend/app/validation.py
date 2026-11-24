from datetime import date

from flask import request

from app.errors import ApiError


def get_json(optional=False):
    data = request.get_json(silent=True)
    if data is None and optional and not request.get_data():
        return {}
    if not isinstance(data, dict):
        raise ApiError(400, "invalid_json", "Request body must be a JSON object")
    return data


def _check_length(value, field, max_length):
    if len(value) > max_length:
        raise ApiError(400, "invalid_field", f"'{field}' must be at most {max_length} characters")
    return value


def required_str(data, field, max_length):
    value = data.get(field)
    if not isinstance(value, str) or not value.strip():
        raise ApiError(400, "missing_field", f"'{field}' is required")
    return _check_length(value.strip(), field, max_length)


def optional_str(data, field, max_length):
    value = data.get(field)
    if value is None:
        return None
    if not isinstance(value, str):
        raise ApiError(400, "invalid_field", f"'{field}' must be a string")
    value = value.strip()
    return _check_length(value, field, max_length) if value else None


def optional_date(data, field):
    value = data.get(field)
    if value is None:
        return None
    try:
        return date.fromisoformat(value)
    except (TypeError, ValueError):
        raise ApiError(400, "invalid_field", f"'{field}' must be a date in YYYY-MM-DD format")


def required_id(data, field):
    value = data.get(field)
    # bool is a subclass of int in Python, so exclude it explicitly
    if not isinstance(value, int) or isinstance(value, bool) or value < 1:
        raise ApiError(400, "missing_field", f"'{field}' must be a positive integer")
    return value


def optional_bool(data, field):
    value = data.get(field)
    if value is None:
        return None
    if not isinstance(value, bool):
        raise ApiError(400, "invalid_field", f"'{field}' must be true or false")
    return value


def optional_choice(value, field, choices):
    if value is None:
        return None
    if value not in choices:
        raise ApiError(400, "invalid_field", f"'{field}' must be one of: {', '.join(choices)}")
    return value


def query_id(name):
    value = request.args.get(name)
    if value is None:
        return None
    if not value.isdigit() or int(value) < 1:
        raise ApiError(400, "invalid_query", f"'{name}' must be a positive integer")
    return int(value)


def query_bool(name):
    value = request.args.get(name)
    if value is None:
        return None
    if value.lower() not in ("true", "false"):
        raise ApiError(400, "invalid_query", f"'{name}' must be true or false")
    return value.lower() == "true"