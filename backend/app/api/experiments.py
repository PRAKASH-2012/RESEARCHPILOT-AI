"""Experiment planner endpoints (suggestions, explicitly labeled)."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.api.access import owned_project
from app.api.deps import get_current_user
from app.database.connection import get_db
from app.database.models import ExperimentPlan, User
from app.schemas import ExperimentGenerateIn, ExperimentUpdateIn
from app.services.experiment_service import generate_experiment_plan
from app.utils.serializers import experiment_out

router = APIRouter(prefix="/experiments", tags=["Experiment Planner"])


def _owned_plan(db: Session, plan_id: str, user: User) -> ExperimentPlan:
    plan = (
        db.query(ExperimentPlan)
        .filter(ExperimentPlan.id == plan_id, ExperimentPlan.user_id == user.id)
        .first()
    )
    if plan is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Experiment plan not found.")
    return plan


@router.post("/generate", status_code=status.HTTP_201_CREATED, summary="Draft an experiment plan from a gap or focus")
async def create_plan(
    payload: ExperimentGenerateIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    project = owned_project(db, payload.project_id, user)
    try:
        plan = await generate_experiment_plan(
            db,
            project,
            gap_id=payload.gap_id,
            focus=payload.focus.strip(),
            constraints=payload.constraints.strip(),
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    return experiment_out(plan)


@router.get("", summary="List experiment plans")
def list_plans(
    project_id: str | None = Query(default=None),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    query = db.query(ExperimentPlan).filter(ExperimentPlan.user_id == user.id)
    if project_id:
        owned_project(db, project_id, user)
        query = query.filter(ExperimentPlan.project_id == project_id)
    plans = query.order_by(ExperimentPlan.updated_at.desc()).limit(50).all()
    return {"items": [experiment_out(plan, include_details=False) for plan in plans], "total": len(plans)}


@router.get("/{plan_id}", summary="Read an experiment plan")
def get_plan(
    plan_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    return experiment_out(_owned_plan(db, plan_id, user))


@router.patch("/{plan_id}", summary="Update plan status or notes")
def update_plan(
    plan_id: str,
    payload: ExperimentUpdateIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    plan = _owned_plan(db, plan_id, user)
    if payload.status is not None:
        plan.status = payload.status
    if payload.notes is not None:
        plan.notes = payload.notes
    db.commit()
    db.refresh(plan)
    return experiment_out(plan)


@router.delete("/{plan_id}", summary="Delete an experiment plan")
def delete_plan(
    plan_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    plan = _owned_plan(db, plan_id, user)
    db.delete(plan)
    db.commit()
    return {"deleted": True, "id": plan_id}
