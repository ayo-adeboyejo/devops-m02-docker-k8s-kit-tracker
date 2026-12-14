import os


class Config:
    DB_HOST = os.getenv("DB_HOST", "localhost")
    DB_PORT = int(os.getenv("DB_PORT", "5432"))
    DB_NAME = os.getenv("DB_NAME", "kittracker")
    DB_USER = os.getenv("DB_USER", "kittracker")
    DB_PASSWORD = os.getenv("DB_PASSWORD")

    DB_POOL_MIN = int(os.getenv("DB_POOL_MIN", "1"))
    DB_POOL_MAX = int(os.getenv("DB_POOL_MAX", "5"))

    SESSION_DAYS = int(os.getenv("SESSION_DAYS", "7"))

    # Local development only: lets Flask serve the frontend folder
    FRONTEND_DIR = os.getenv("FRONTEND_DIR")

    @classmethod
    def validate(cls):
        # No default for the password: fail at startup rather than run misconfigured
        if not cls.DB_PASSWORD:
            raise RuntimeError("DB_PASSWORD environment variable is not set")

    @classmethod
    def conninfo(cls):
        return (
            f"host={cls.DB_HOST} port={cls.DB_PORT} dbname={cls.DB_NAME} "
            f"user={cls.DB_USER} password={cls.DB_PASSWORD} connect_timeout=3"
        )