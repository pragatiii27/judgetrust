from fastapi import APIRouter
from sqlalchemy import select

from app.api.deps import CurrentUser, DbDep
from app.models import AppSetting
from app.schemas.settings import AppSettingsOut, AppSettingsPatch
from app.services import auth_service

router = APIRouter(prefix="/api/settings", tags=["settings"])


# Appearance settings are personal: always the user's own workspace, even while labelling in someone else's.
def _load(db, ws_id: str) -> AppSettingsOut:  # noqa: ANN001
    rows = db.scalars(select(AppSetting).where(AppSetting.workspace_id == ws_id))
    stored = {r.key: r.value for r in rows}
    return AppSettingsOut(**{k: v for k, v in stored.items() if k in AppSettingsOut.model_fields})


@router.get("", response_model=AppSettingsOut)
def get_settings_(user: CurrentUser, db: DbDep):
    return _load(db, auth_service.workspace_for(db, user).id)


@router.patch("", response_model=AppSettingsOut)
def patch_settings(body: AppSettingsPatch, user: CurrentUser, db: DbDep):
    ws_id = auth_service.workspace_for(db, user).id
    for key, value in body.model_dump(exclude_unset=True).items():
        row = db.scalar(select(AppSetting).where(AppSetting.workspace_id == ws_id, AppSetting.key == key))
        if row is None:
            db.add(AppSetting(workspace_id=ws_id, key=key, value=value))
        else:
            row.value = value
    db.commit()
    return _load(db, ws_id)
