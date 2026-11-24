import logging
from datetime import date, datetime

from flask import Flask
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

    from app.routes import checkouts, crew, health, kit, productions
    app.register_blueprint(health.bp)
    app.register_blueprint(productions.bp)
    app.register_blueprint(crew.bp)
    app.register_blueprint(kit.bp)
    app.register_blueprint(checkouts.bp)

    return app