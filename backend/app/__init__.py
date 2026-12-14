import logging
import os
from datetime import date, datetime

from flask import Flask, send_from_directory
from flask.json.provider import DefaultJSONProvider

from app.config import Config
from app.db import init_pool
from app.errors import register_error_handlers


class JSONProvider(DefaultJSONProvider):
    # Flask's default turns dates into "Tue, 01 Sep 2026 00:00:00 GMT"; use ISO 8601
    @staticmethod
    def default(o):
        if isinstance(o, (date, datetime)):
            return o.isoformat()
        return DefaultJSONProvider.default(o)


def create_app(config=Config):
    config.validate()

    app = Flask(__name__)
    app.json = JSONProvider(app)
    app.json.sort_keys = False

    logging.basicConfig(level=logging.INFO,
                        format="%(asctime)s %(levelname)s %(name)s: %(message)s")

    init_pool(config)
    register_error_handlers(app)

    from app import auth
    from app.routes import checkouts, crew, health, kit, productions
    app.before_request(auth.require_login)
    app.register_blueprint(auth.bp)
    app.register_blueprint(health.bp)
    app.register_blueprint(productions.bp)
    app.register_blueprint(crew.bp)
    app.register_blueprint(kit.bp)
    app.register_blueprint(checkouts.bp)

    if config.FRONTEND_DIR:
        serve_frontend(app, config.FRONTEND_DIR)

    return app


def serve_frontend(app, folder):
    # Local development only; in containers Nginx serves the frontend
    folder = os.path.abspath(folder)

    @app.get("/")
    def frontend_index():
        return send_from_directory(folder, "index.html")

    @app.get("/<path:filename>")
    def frontend_file(filename):
        return send_from_directory(folder, filename)