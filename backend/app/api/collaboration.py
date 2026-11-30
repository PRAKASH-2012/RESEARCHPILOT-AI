"""Team collaboration: teams, members, project sharing and threaded comments."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.api.access import accessible_team, owned_project, project_access, team_role
from app.api.deps import get_current_user
from app.database.connection import get_db
from app.database.models import (
    Comment,
    Paper,
    PaperAnalysis,
    ProjectShare,
    Report,
    ResearchGap,
    ResearchProject,
    Team,
    TeamMember,
    User,
)
from app.schemas import CommentCreateIn, ProjectShareIn, TeamCreateIn, TeamMemberIn
from app.utils.serializers import comment_out, iso, team_out

router = APIRouter(prefix="/collaboration", tags=["Team Collaboration"])


def _team_detail(db: Session, team: Team, role: str) -> dict:
    memberships = (
        db.query(TeamMember, User)
        .join(User, User.id == TeamMember.user_id)
        .filter(TeamMember.team_id == team.id)
        .order_by(TeamMember.created_at)
        .all()
    )
    owner = db.query(User).filter(User.id == team.owner_id).first()
    shares = (
        db.query(ProjectShare, ResearchProject)
        .join(ResearchProject, ResearchProject.id == ProjectShare.project_id)
        .filter(ProjectShare.team_id == team.id)
        .order_by(ProjectShare.created_at.desc())
        .all()
    )
    data = team_out(team, role, member_count=len(memberships) + 1, project_count=len(shares))
    data["owner"] = (
        {"id": owner.id, "full_name": owner.full_name, "email": owner.email} if owner else None
    )
    data["members"] = [
        {
            "user_id": membership.user_id,
            "full_name": user.full_name,
            "email": user.email,
            "role": membership.role,
            "joined_at": iso(membership.created_at),
        }
        for membership, user in memberships
    ]
    data["projects"] = [
        {
            "project_id": share.project_id,
            "title": project.title,
            "topic": project.topic,
            "status": project.status,
            "permission": share.permission,
            "shared_at": iso(share.created_at),
        }
        for share, project in shares
    ]
    return data


@router.post("/teams", status_code=status.HTTP_201_CREATED, summary="Create a research team")
def create_team(
    payload: TeamCreateIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    team = Team(owner_id=user.id, name=payload.name.strip(), description=payload.description.strip())
    db.add(team)
    db.commit()
    db.refresh(team)
    return _team_detail(db, team, "owner")


@router.get("/teams", summary="List teams you own or belong to")
def list_teams(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    owned = db.query(Team).filter(Team.owner_id == user.id).all()
    member_team_ids = {
        row[0] for row in db.query(TeamMember.team_id).filter(TeamMember.user_id == user.id).all()
    }
    joined = db.query(Team).filter(Team.id.in_(member_team_ids)).all() if member_team_ids else []
    teams = {team.id: team for team in owned + joined}
    items = []
    for team in sorted(teams.values(), key=lambda item: item.created_at, reverse=True):
        role = "owner" if team.owner_id == user.id else (
            db.query(TeamMember)
            .filter(TeamMember.team_id == team.id, TeamMember.user_id == user.id)
            .first()
            .role
        )
        member_count = db.query(TeamMember).filter(TeamMember.team_id == team.id).count() + 1
        project_count = db.query(ProjectShare).filter(ProjectShare.team_id == team.id).count()
        items.append(team_out(team, role, member_count=member_count, project_count=project_count))
    return {"items": items, "total": len(items)}


@router.get("/teams/{team_id}", summary="Team details, members and shared projects")
def get_team(
    team_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    team, role = accessible_team(db, team_id, user)
    return _team_detail(db, team, role)


@router.delete("/teams/{team_id}", summary="Delete a team (owner only)")
def delete_team(
    team_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    team = db.query(Team).filter(Team.id == team_id).first()
    if team is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Team not found.")
    if team.owner_id != user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only the team owner can delete it.")
    db.query(TeamMember).filter(TeamMember.team_id == team.id).delete(synchronize_session=False)
    db.query(ProjectShare).filter(ProjectShare.team_id == team.id).delete(synchronize_session=False)
    db.query(Comment).filter(Comment.team_id == team.id).update({"team_id": None}, synchronize_session=False)
    db.delete(team)
    db.commit()
    return {"deleted": True, "id": team_id}


@router.post("/teams/{team_id}/members", status_code=status.HTTP_201_CREATED, summary="Add a member by email")
def add_member(
    team_id: str,
    payload: TeamMemberIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    team, _ = accessible_team(db, team_id, user, admin=True)
    member = db.query(User).filter(User.email == payload.email.lower()).first()
    if member is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No ResearchPilot account uses that email address. Ask them to register first.",
        )
    if member.id == team.owner_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="The team owner is already a member.")
    membership = (
        db.query(TeamMember)
        .filter(TeamMember.team_id == team.id, TeamMember.user_id == member.id)
        .first()
    )
    if membership is None:
        membership = TeamMember(team_id=team.id, user_id=member.id, role=payload.role)
        db.add(membership)
    else:
        membership.role = payload.role
    db.commit()
    return _team_detail(db, team, team_role(db, team, user) or "member")


@router.delete("/teams/{team_id}/members/{member_id}", summary="Remove a team member")
def remove_member(
    team_id: str,
    member_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    team, _ = accessible_team(db, team_id, user, admin=True)
    if member_id == team.owner_id:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="The team owner cannot be removed.")
    deleted = (
        db.query(TeamMember)
        .filter(TeamMember.team_id == team.id, TeamMember.user_id == member_id)
        .delete(synchronize_session=False)
    )
    db.commit()
    return {"deleted": bool(deleted), "member_id": member_id}


@router.post("/teams/{team_id}/projects", status_code=status.HTTP_201_CREATED, summary="Share a project with a team")
def share_project(
    team_id: str,
    payload: ProjectShareIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    team, _ = accessible_team(db, team_id, user, admin=True)
    project = owned_project(db, payload.project_id, user)
    share = (
        db.query(ProjectShare)
        .filter(ProjectShare.team_id == team.id, ProjectShare.project_id == project.id)
        .first()
    )
    if share is None:
        share = ProjectShare(
            team_id=team.id,
            project_id=project.id,
            shared_by=user.id,
            permission=payload.permission,
        )
        db.add(share)
    else:
        share.permission = payload.permission
    db.commit()
    db.refresh(share)
    return {
        "project_id": project.id,
        "team_id": team.id,
        "permission": share.permission,
        "shared_at": iso(share.created_at),
    }


@router.delete("/teams/{team_id}/projects/{project_id}", summary="Stop sharing a project with a team")
def unshare_project(
    team_id: str,
    project_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    team, _ = accessible_team(db, team_id, user, admin=True)
    owned_project(db, project_id, user)
    deleted = (
        db.query(ProjectShare)
        .filter(ProjectShare.team_id == team.id, ProjectShare.project_id == project_id)
        .delete(synchronize_session=False)
    )
    db.commit()
    return {"deleted": bool(deleted), "project_id": project_id}


@router.get("/projects/{project_id}", summary="Shared project workspace for team members")
def shared_project(
    project_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    project, permission = project_access(db, project_id, user)
    papers = (
        db.query(Paper)
        .filter(Paper.project_id == project.id)
        .order_by(Paper.relevance_score.desc())
        .limit(100)
        .all()
    )
    analyses = (
        db.query(PaperAnalysis)
        .filter(PaperAnalysis.paper_id.in_([paper.id for paper in papers]))
        .all()
        if papers
        else []
    )
    analysis_map = {analysis.paper_id: analysis for analysis in analyses}
    gaps = (
        db.query(ResearchGap)
        .filter(ResearchGap.project_id == project.id)
        .order_by(ResearchGap.created_at)
        .limit(30)
        .all()
    )
    reports = (
        db.query(Report)
        .filter(Report.project_id == project.id)
        .order_by(Report.created_at.desc())
        .limit(20)
        .all()
    )
    comments = (
        db.query(Comment, User)
        .join(User, User.id == Comment.user_id)
        .filter(Comment.project_id == project.id)
        .order_by(Comment.created_at)
        .all()
    )
    return {
        "project": {
            "id": project.id,
            "title": project.title,
            "topic": project.topic,
            "domain": project.domain,
            "objective": project.objective,
            "status": project.status,
            "progress": project.progress,
            "owner_id": project.user_id,
            "permission": permission,
            "created_at": iso(project.created_at),
        },
        "papers": [
            {
                "id": paper.id,
                "title": paper.title,
                "authors": paper.authors or [],
                "year": paper.year,
                "venue": paper.venue,
                "source": paper.source,
                "citation_count": paper.citation_count,
                "url": paper.url,
                "is_analyzed": bool(analysis_map.get(paper.id)),
                "summary": analysis_map.get(paper.id).summary if analysis_map.get(paper.id) else "",
            }
            for paper in papers
        ],
        "gaps": [
            {
                "id": gap.id,
                "title": gap.title,
                "description": gap.description,
                "suggested_direction": gap.suggested_direction,
                "confidence": gap.confidence,
            }
            for gap in gaps
        ],
        "reports": [
            {
                "id": report.id,
                "title": report.title,
                "summary": report.summary,
                "created_at": iso(report.created_at),
            }
            for report in reports
        ],
        "comments": [comment_out(comment, author) for comment, author in comments],
        "can_comment": permission in {"owner", "comment"},
    }


def _target_project(db: Session, payload: CommentCreateIn, user: User) -> tuple[str | None, str]:
    if payload.project_id:
        project, permission = project_access(db, payload.project_id, user)
        return project.id, permission
    if payload.paper_id:
        paper = db.query(Paper).filter(Paper.id == payload.paper_id).first()
        if paper is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Paper not found.")
        if paper.user_id == user.id:
            return paper.project_id, "owner"
        if paper.project_id:
            project, permission = project_access(db, paper.project_id, user)
            return project.id, permission
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Paper not found.")
    if payload.report_id:
        report = db.query(Report).filter(Report.id == payload.report_id).first()
        if report is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Report not found.")
        if report.user_id == user.id:
            return report.project_id, "owner"
        project, permission = project_access(db, report.project_id, user)
        return project.id, permission
    if payload.team_id:
        _, role = accessible_team(db, payload.team_id, user)
        return None, role
    raise HTTPException(
        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        detail="A team, project, paper or report is required.",
    )


@router.post("/comments", status_code=status.HTTP_201_CREATED, summary="Add a comment")
def create_comment(
    payload: CommentCreateIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    project_id, permission = _target_project(db, payload, user)
    if permission == "view":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="This project is shared read-only.")
    comment = Comment(
        user_id=user.id,
        team_id=payload.team_id,
        project_id=project_id,
        paper_id=payload.paper_id,
        report_id=payload.report_id,
        body=payload.body,
    )
    db.add(comment)
    db.commit()
    db.refresh(comment)
    return comment_out(comment, user)


@router.get("/comments", summary="List comments on a team, project, paper or report")
def list_comments(
    team_id: str | None = Query(default=None),
    project_id: str | None = Query(default=None),
    paper_id: str | None = Query(default=None),
    report_id: str | None = Query(default=None),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    query = db.query(Comment, User).join(User, User.id == Comment.user_id)
    if team_id:
        accessible_team(db, team_id, user)
        query = query.filter(Comment.team_id == team_id)
    elif project_id:
        project_access(db, project_id, user)
        query = query.filter(Comment.project_id == project_id)
    elif paper_id:
        paper = db.query(Paper).filter(Paper.id == paper_id).first()
        if paper is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Paper not found.")
        if paper.user_id != user.id:
            if not paper.project_id:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Paper not found.")
            project_access(db, paper.project_id, user)
        query = query.filter(Comment.paper_id == paper_id)
    elif report_id:
        report = db.query(Report).filter(Report.id == report_id).first()
        if report is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Report not found.")
        if report.user_id != user.id:
            project_access(db, report.project_id, user)
        query = query.filter(Comment.report_id == report_id)
    else:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Provide a team, project, paper or report id.",
        )
    rows = query.order_by(Comment.created_at).limit(300).all()
    return {"items": [comment_out(comment, author) for comment, author in rows], "total": len(rows)}


@router.delete("/comments/{comment_id}", summary="Delete your comment or moderate as owner/admin")
def delete_comment(
    comment_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    comment = db.query(Comment).filter(Comment.id == comment_id).first()
    if comment is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Comment not found.")
    allowed = comment.user_id == user.id
    if not allowed and comment.team_id:
        team = db.query(Team).filter(Team.id == comment.team_id).first()
        if team is not None:
            role = team_role(db, team, user)
            allowed = role in {"owner", "admin"}
    if not allowed and comment.project_id:
        project = db.query(ResearchProject).filter(ResearchProject.id == comment.project_id).first()
        allowed = bool(project and project.user_id == user.id)
    if not allowed:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="You cannot delete this comment.")
    db.delete(comment)
    db.commit()
    return {"deleted": True, "id": comment_id}
