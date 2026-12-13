from fastapi import APIRouter
from sqlalchemy import func, select

from app.api.deps import Ctx
from app.models import Dataset, Experiment, Run, TestCase

router = APIRouter(prefix="/api/overview", tags=["overview"])


@router.get("")
def overview(ctx: Ctx):
    """Workspace totals, all counted from stored rows."""
    ws = ctx.workspace.id
    runs_by_status = dict(
        ctx.db.execute(
            select(Run.status, func.count())
            .join(Experiment)
            .where(Experiment.workspace_id == ws)
            .group_by(Run.status)
        ).all()
    )
    cases = dict(
        ctx.db.execute(
            select(TestCase.verdict, func.count())
            .join(Run)
            .join(Experiment)
            .where(Experiment.workspace_id == ws, TestCase.verdict.is_not(None))
            .group_by(TestCase.verdict)
        ).all()
    )
    recent = ctx.db.execute(
        select(Run.id, Experiment.name, Run.run_number, Run.status, Run.created_at, Run.finished_at)
        .join(Experiment)
        .where(Experiment.workspace_id == ws)
        .order_by(Run.created_at.desc())
        .limit(8)
    ).all()
    return {
        "experiments": ctx.db.scalar(
            select(func.count()).select_from(Experiment).where(Experiment.workspace_id == ws)
        ),
        "datasets": ctx.db.scalar(
            select(func.count()).select_from(Dataset).where(Dataset.workspace_id == ws)
        ),
        "runs_by_status": runs_by_status,
        "cases_by_verdict": cases,
        "cases_processed": sum(cases.values()),
        "recent_runs": [
            {
                "id": r[0],
                "experiment_name": r[1],
                "run_number": r[2],
                "status": r[3],
                "created_at": r[4].isoformat(),
                "finished_at": r[5].isoformat() if r[5] else None,
            }
            for r in recent
        ],
    }
