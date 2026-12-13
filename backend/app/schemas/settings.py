from typing import Literal

from pydantic import BaseModel, Field


class AppSettingsOut(BaseModel):
    theme: Literal["light", "dark", "system"] = "dark"
    palette: Literal["nebula", "gold", "aurora"] = "nebula"
    reduced_motion: bool = False
    render_3d: Literal["high", "low", "off"] = "high"
    default_target_model: str | None = None
    default_judge_model: str | None = None


class AppSettingsPatch(BaseModel):
    theme: Literal["light", "dark", "system"] | None = None
    palette: Literal["nebula", "gold", "aurora"] | None = None
    reduced_motion: bool | None = None
    render_3d: Literal["high", "low", "off"] | None = None
    default_target_model: str | None = Field(default=None, max_length=200)
    default_judge_model: str | None = Field(default=None, max_length=200)
