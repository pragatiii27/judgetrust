from fastapi import APIRouter, Request, Response

from app.api.deps import CurrentUser, DbDep, SettingsDep
from app.core.config import Settings
from app.schemas.auth import LoginIn, SignupIn, UserOut, WorkspaceOut
from app.services import audit_service, auth_service

router = APIRouter(prefix="/api/auth", tags=["auth"])


def _set_cookie(response: Response, token: str, settings: Settings) -> None:
    response.set_cookie(
        settings.session_cookie_name,
        token,
        max_age=settings.session_days * 86400,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
        path="/",
    )


def _user_out(db, user) -> UserOut:  # noqa: ANN001
    ws = auth_service.workspace_for(db, user)
    return UserOut(
        id=user.id,
        email=user.email,
        display_name=user.display_name,
        workspace=WorkspaceOut(id=ws.id, name=ws.name),
    )


@router.get("/config")
def public_config(db: DbDep, settings: SettingsDep):
    """What the login and sign-up pages need to know before anyone is logged in."""
    return {"signup": auth_service.signup_allowed(db, settings.signup_mode)}


@router.post("/signup", response_model=UserOut, status_code=201)
def signup(body: SignupIn, response: Response, db: DbDep, settings: SettingsDep):
    user = auth_service.signup(db, body.email, body.display_name, body.password, settings.signup_mode)
    _set_cookie(response, auth_service.create_session(db, user, settings), settings)
    return _user_out(db, user)


@router.post("/login", response_model=UserOut)
def login(body: LoginIn, request: Request, response: Response, db: DbDep, settings: SettingsDep):
    user = auth_service.authenticate(db, request.app.state.login_throttle, body.email, body.password)
    audit_service.record(db, auth_service.workspace_for(db, user).id, user, "auth.login")
    _set_cookie(response, auth_service.create_session(db, user, settings), settings)
    return _user_out(db, user)


@router.post("/logout", status_code=204)
def logout(request: Request, response: Response, db: DbDep, settings: SettingsDep):
    token = request.cookies.get(settings.session_cookie_name)
    if token:
        auth_service.revoke_session(db, token)
    response.delete_cookie(settings.session_cookie_name, path="/")
    response.status_code = 204
    return response


@router.get("/me", response_model=UserOut)
def me(user: CurrentUser, db: DbDep):
    return _user_out(db, user)
