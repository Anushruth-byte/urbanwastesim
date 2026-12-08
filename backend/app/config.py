from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

REPO_ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="UWS_", env_file=".env", extra="ignore")

    database_url: str = "postgresql+psycopg://urbanwaste:urbanwaste@localhost:5432/urbanwastesim"
    data_dir: Path = REPO_ROOT / "data"
    grid_cell_m: float = 100.0
    cors_origins: list[str] = ["http://localhost:5180", "http://127.0.0.1:5180"]
    seed_on_startup: bool = True


settings = Settings()
