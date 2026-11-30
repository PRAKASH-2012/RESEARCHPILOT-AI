"""Shared ownership and team-access checks for the advanced routers."""
from __future__ import annotations

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.database.models import (
    Paper,
    ProjectShare,
    ResearchProject,
    Team,
    TeamMember,
    User,
)


def owned_project(db: Session, project_id: str, user: User) -> ResearchProject:
    project = (
        db.query(ResearchProject)
        .filter(ResearchProject.id == project_id, ResearchProject.user_id == user.id)
        .first()
    )
    if project is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Research project not found.")
    return project


def owned_paper(db: Session, paper_id: str, user: User) -> Paper:
    paper = db.query(Paper).filter(Paper.id == paper_id, Paper.user_id == user.id).first()
    if paper is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Paper not found.")
    return paper


def team_role(db: Session, team: Team, user: User) -> str | None:
    if team.owner_id == user.id:
        return "owner"
    membership = (
        db.query(TeamMember)
        .filter(TeamMember.team_id == team.id, TeamMember.user_id == user.id)
        .first()
    )
    return membership.role if membership else None


def accessible_team(db: Session, team_id: str, user: User, *, admin: bool = False) -> tuple[Team, str]:
    team = db.query(Team).filter(Team.id == team_id).first()
    if team is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Team not found.")
    role = team_role(db, team, user)
    if role is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Team not found.")
    if admin and role not in {"owner", "admin"}:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Team admin access required.")
    return team, role


def project_access(db: Session, project_id: str, user: User) -> tuple[ResearchProject, str]:
    """Return a project and the user's access level.

    Owners get ``owner``.  A team member with a shared project gets the share
    permission (``view`` or ``comment``).  Unauthorized callers receive 404 so
    project existence is not disclosed.
    """
    project = db.query(ResearchProject).filter(ResearchProject.id == project_id).first()
    if project is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Research project not found.")
    if project.user_id == user.id:
        return project, "owner"
    team_ids = user_team_ids(db, user)
    if not team_ids:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Research project not found.")
    share = (
        db.query(ProjectShare)
        .filter(ProjectShare.project_id == project.id, ProjectShare.team_id.in_(team_ids))
        .order_by(ProjectShare.created_at.desc())
        .first()
    )
    if share is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Research project not found.")
    return project, share.permission


def user_team_ids(db: Session, user: User) -> set[str]:
    owned = {row[0] for row in db.query(Team.id).filter(Team.owner_id == user.id).all()}
    member = {
        row[0]
        for row in db.query(TeamMember.team_id).filter(TeamMember.user_id == user.id).all()
    }
    return owned | member
