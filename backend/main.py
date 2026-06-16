import asyncio
import sys
import logging
from contextlib import asynccontextmanager
from fastapi import FastAPI, Depends, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session
import uvicorn
from datetime import datetime, timezone, timedelta
from apscheduler.triggers.interval import IntervalTrigger

from core.database import engine, Base, get_database, SessionLocal
from core.gemini import generate_proposal_draft, embed_text, build_embed_text
from core.models import Tender, Proposal, ProposalEmbedding, GenerateRequest
from core.scheduler import create_scheduler, run_scraper_now

if sys.platform == "win32":
    loop = asyncio.ProactorEventLoop()
    asyncio.set_event_loop(loop)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s - %(levelname)s - %(message)s"
)
logger = logging.getLogger(__name__)


# ---------------------------------------------------------------------------
# RAG helper — called after admin approves a proposal
# ---------------------------------------------------------------------------

async def store_proposal_embedding(reference_number: str, db: Session) -> None:
    """
    Fetches the approved proposal + its tender, generates a Gemini embedding,
    and upserts it into proposal_embeddings.

    Called as a background task so it never blocks the approval response.
    """
    try:
        proposal = db.query(Proposal).filter(
            Proposal.reference_number == reference_number
        ).first()
        tender = db.query(Tender).filter(
            Tender.reference_number == reference_number
        ).first()

        if not proposal or not tender:
            logger.warning(f"RAG embed skipped — proposal or tender not found: {reference_number}")
            return

        content = proposal.edited_content or proposal.draft_content or ""
        text_to_embed = build_embed_text(tender.title, tender.organization, content)

        embedding = await embed_text(text_to_embed)

        # Upsert — replace if already exists
        existing = db.query(ProposalEmbedding).filter(
            ProposalEmbedding.reference_number == reference_number
        ).first()

        if existing:
            existing.embedding = embedding
            existing.embed_text = text_to_embed
        else:
            db.add(ProposalEmbedding(
                reference_number=reference_number,
                embedding=embedding,
                embed_text=text_to_embed,
            ))

        db.commit()
        logger.info(f"RAG: stored embedding for approved proposal {reference_number}")

    except Exception as e:
        logger.error(f"RAG: failed to store embedding for {reference_number}: {e}")
        # Never raise — background task failure must not affect the main flow


# ---------------------------------------------------------------------------
# App lifespan
# ---------------------------------------------------------------------------

@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("Application starting up...")
    Base.metadata.create_all(bind=engine, checkfirst=True)
    logger.info("Database tables created or verified")

    scheduler = create_scheduler()
    scheduler.add_job(
        auto_delete_rejected_proposals,
        trigger=IntervalTrigger(hours=24),
        id="auto_delete_job",
        name="Auto Delete Rejected Proposals",
        replace_existing=True
    )
    scheduler.start()
    logger.info("Scheduler started")

    asyncio.create_task(run_scraper_now())
    logger.info("Initial scraper run triggered in background")
    yield
    logger.info("Application shutting down...")
    scheduler.shutdown(wait=False)


app = FastAPI(
    title="Automated RFP Generation Pipeline - India Edition",
    description="Monitors Indian government tenders and generates AI proposals",
    version="1.0.0",
    lifespan=lifespan
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------------------------------------------------------------------------
# Health
# ---------------------------------------------------------------------------

@app.get("/health")
def health_check():
    return {"status": "healthy"}

@app.get("/")
def root():
    return {"message": "RFP Generation Pipeline is running"}


# ---------------------------------------------------------------------------
# Tenders
# ---------------------------------------------------------------------------

@app.get("/tenders")
def get_tenders(db: Session = Depends(get_database)):
    tenders = db.query(Tender).all()
    return [
        {
            "reference_number": t.reference_number,
            "title": t.title,
            "organization": t.organization,
            "epublished_date": t.epublished_date,
            "closing_date": t.closing_date,
            "opening_date": t.opening_date,
            "source_link": t.source_link,
            "corrigendum_status": t.corrigendum_status,
            "proposal_drafted": t.proposal_drafted,
            "created_at": t.created_at,
        }
        for t in tenders
    ]

@app.post("/scrape")
async def trigger_scrape():
    await run_scraper_now()
    return {"message": "Scraper triggered — running in background"}

@app.get("/tenders/{reference_number}")
def get_tender(reference_number: str, db: Session = Depends(get_database)):
    tender = db.query(Tender).filter(Tender.reference_number == reference_number).first()
    if not tender:
        raise HTTPException(status_code=404, detail=f"Tender {reference_number} not found")
    return {
        "reference_number": tender.reference_number,
        "title": tender.title,
        "organization": tender.organization,
        "epublished_date": tender.epublished_date,
        "closing_date": tender.closing_date,
        "opening_date": tender.opening_date,
        "description": tender.description,
        "source_link": tender.source_link,
        "corrigendum_status": tender.corrigendum_status,
        "proposal_drafted": tender.proposal_drafted,
        "created_at": tender.created_at,
    }


# ---------------------------------------------------------------------------
# Generate draft — RAG-enhanced
# ---------------------------------------------------------------------------

@app.post("/generate-draft")
async def generate_proposal(request: GenerateRequest, db: Session = Depends(get_database)):
    reference_number = request.reference_number

    tender = db.query(Tender).filter(Tender.reference_number == reference_number).first()
    if not tender:
        raise HTTPException(status_code=404, detail=f"Tender {reference_number} not found")

    existing_proposal = db.query(Proposal).filter(
        Proposal.reference_number == reference_number
    ).first()
    if existing_proposal:
        return {
            "reference_number": reference_number,
            "draft_content": existing_proposal.draft_content,
            "already_existed": True,
            "rag_used": False,
        }

    tender_dict = {
        "reference_number": tender.reference_number,
        "title": tender.title,
        "organization": tender.organization,
        "epublished_date": tender.epublished_date,
        "closing_date": tender.closing_date,
        "opening_date": tender.opening_date,
        "corrigendum_status": tender.corrigendum_status,
        "description": tender.description,
        "source_link": tender.source_link,
    }

    # Load all stored embeddings for RAG retrieval
    # We load them all into memory here — at typical scale (hundreds of proposals)
    # this is faster and simpler than a vector DB round-trip.
    all_embeddings = db.query(ProposalEmbedding).all()
    stored_embeddings = [
        {
            "reference_number": e.reference_number,
            "embedding": e.embedding,
            "embed_text": e.embed_text,
        }
        for e in all_embeddings
    ] if all_embeddings else None

    try:
        logger.info(
            f"Generating proposal for tender: {reference_number} "
            f"({'with' if stored_embeddings else 'without'} RAG context, "
            f"{len(stored_embeddings) if stored_embeddings else 0} embeddings available)"
        )
        draft_content = await generate_proposal_draft(tender_dict, stored_embeddings)
    except Exception as e:
        logger.error(f"Proposal generation failed for {reference_number}: {e}")
        raise HTTPException(status_code=500, detail=f"Proposal generation failed: {str(e)}")

    new_proposal = Proposal(
        reference_number=reference_number,
        draft_content=draft_content,
    )
    db.add(new_proposal)
    tender.proposal_drafted = True
    db.commit()

    return {
        "reference_number": reference_number,
        "draft_content": draft_content,
        "already_existed": False,
        "rag_used": bool(stored_embeddings),
    }


# ---------------------------------------------------------------------------
# Proposals
# ---------------------------------------------------------------------------

@app.get("/proposals")
def get_proposals(db: Session = Depends(get_database)):
    proposals = db.query(Proposal).all()
    return [
        {
            "reference_number": p.reference_number,
            "draft_content": p.draft_content,
            "created_at": p.created_at,
            "status": p.status,
        }
        for p in proposals
    ]

@app.get("/proposals/{reference_number}")
def get_proposal(reference_number: str, db: Session = Depends(get_database)):
    proposal = db.query(Proposal).filter(Proposal.reference_number == reference_number).first()
    if not proposal:
        raise HTTPException(status_code=404, detail=f"Proposal for tender {reference_number} not found")
    return {
        "reference_number": proposal.reference_number,
        "draft_content": proposal.draft_content,
        "created_at": proposal.created_at,
    }

@app.put("/proposals/{reference_number}")
async def update_proposal(reference_number: str, request: dict, db: Session = Depends(get_database)):
    proposal = db.query(Proposal).filter(Proposal.reference_number == reference_number).first()
    if not proposal:
        raise HTTPException(status_code=404, detail="Proposal not found")
    proposal.edited_content = request.get("edited_content")
    proposal.status = "edited"
    db.commit()
    return {"message": "Proposal saved successfully"}

@app.post("/proposals/{reference_number}/submit")
async def submit_proposal(reference_number: str, request: dict, db: Session = Depends(get_database)):
    proposal = db.query(Proposal).filter(Proposal.reference_number == reference_number).first()
    if not proposal:
        raise HTTPException(status_code=404, detail="Proposal not found")

    proposal.status = "submitted"
    proposal.submitted_by = request.get("user_id")
    proposal.submitted_at = datetime.now(timezone.utc)

    tender = db.query(Tender).filter(Tender.reference_number == reference_number).first()
    if tender:
        tender.proposal_drafted = False

    db.commit()
    return {"message": "Proposal submitted for review"}

@app.delete("/proposals/{reference_number}")
def delete_user_proposal(reference_number: str, db: Session = Depends(get_database)):
    proposal = db.query(Proposal).filter(Proposal.reference_number == reference_number).first()
    if not proposal:
        raise HTTPException(status_code=404, detail="Proposal not found")
    tender = db.query(Tender).filter(Tender.reference_number == reference_number).first()
    if tender:
        tender.proposal_drafted = False
    db.delete(proposal)
    db.commit()
    return {"message": "Proposal deleted successfully"}


# ---------------------------------------------------------------------------
# Admin
# ---------------------------------------------------------------------------

@app.get("/admin/proposals")
def get_submitted_proposals(db: Session = Depends(get_database)):
    proposals = db.query(Proposal).filter(
        Proposal.status.in_(["submitted", "approved", "rejected"])
    ).all()
    return [
        {
            "reference_number": p.reference_number,
            "draft_content": p.draft_content,
            "edited_content": p.edited_content,
            "status": p.status,
            "submitted_by": p.submitted_by,
            "submitted_at": p.submitted_at,
            "created_at": p.created_at,
        }
        for p in proposals
    ]

@app.put("/admin/proposals/{reference_number}/status")
async def update_proposal_status(
    reference_number: str, request: dict, db: Session = Depends(get_database)
):
    proposal = db.query(Proposal).filter(Proposal.reference_number == reference_number).first()
    if not proposal:
        raise HTTPException(status_code=404, detail="Proposal not found")

    new_status = request.get("status")
    proposal.status = new_status

    if new_status == "rejected":
        proposal.rejected_at = datetime.now(timezone.utc)
    else:
        proposal.rejected_at = None

    db.commit()

    # RAG: when a proposal is approved, store its embedding in the background
    # so future drafts for similar tenders can learn from it.
    if new_status == "approved":
        asyncio.create_task(store_proposal_embedding(reference_number, SessionLocal()))
        logger.info(f"RAG: triggered background embedding for approved proposal {reference_number}")

    return {"message": f"Proposal {proposal.status}"}

@app.get("/admin/recycle-bin")
def get_recycle_bin(db: Session = Depends(get_database)):
    proposals = db.query(Proposal).filter(Proposal.status == "rejected").all()
    result = []
    for p in proposals:
        if p.rejected_at:
            rejected_at = p.rejected_at.replace(tzinfo=timezone.utc)
            days_elapsed = (datetime.now(timezone.utc) - rejected_at).days
            days_remaining = max(0, 30 - days_elapsed)
        else:
            days_remaining = 30
        result.append({
            "reference_number": p.reference_number,
            "draft_content": p.draft_content,
            "edited_content": p.edited_content,
            "status": p.status,
            "submitted_by": p.submitted_by,
            "submitted_at": p.submitted_at,
            "rejected_at": p.rejected_at,
            "days_remaining": days_remaining,
        })
    return result

@app.delete("/admin/proposals/{reference_number}")
def delete_proposal(reference_number: str, db: Session = Depends(get_database)):
    proposal = db.query(Proposal).filter(Proposal.reference_number == reference_number).first()
    if not proposal:
        raise HTTPException(status_code=404, detail="Proposal not found")
    tender = db.query(Tender).filter(Tender.reference_number == reference_number).first()
    if tender:
        tender.proposal_drafted = False
    db.delete(proposal)
    # Also clean up the embedding if it exists
    embedding = db.query(ProposalEmbedding).filter(
        ProposalEmbedding.reference_number == reference_number
    ).first()
    if embedding:
        db.delete(embedding)
    db.commit()
    return {"message": "Proposal permanently deleted"}

@app.put("/admin/proposals/{reference_number}/restore")
def restore_proposal(reference_number: str, db: Session = Depends(get_database)):
    proposal = db.query(Proposal).filter(Proposal.reference_number == reference_number).first()
    if not proposal:
        raise HTTPException(status_code=404, detail="Proposal not found")
    proposal.status = "submitted"
    proposal.rejected_at = None
    db.commit()
    return {"message": "Proposal restored"}


# ---------------------------------------------------------------------------
# RAG debug endpoint — useful during development
# ---------------------------------------------------------------------------

@app.get("/admin/rag-stats")
def get_rag_stats(db: Session = Depends(get_database)):
    """Returns how many embeddings are stored — useful to verify RAG is working."""
    count = db.query(ProposalEmbedding).count()
    entries = db.query(ProposalEmbedding).all()
    return {
        "total_embeddings": count,
        "entries": [
            {"reference_number": e.reference_number, "created_at": e.created_at}
            for e in entries
        ],
    }

# ---------------------------------------------------------------------------
# Analytics endpoint
# ---------------------------------------------------------------------------

@app.get("/admin/analytics")
def get_analytics(db: Session = Depends(get_database)):
    """
    Aggregates proposal and tender stats for the analytics dashboard.
    All heavy lifting done server-side so the frontend just renders.
    """
    from collections import defaultdict

    all_proposals = db.query(Proposal).all()
    all_tenders   = db.query(Tender).all()

    # --- Status breakdown ---
    status_counts: dict[str, int] = defaultdict(int)
    for p in all_proposals:
        status_counts[p.status or "draft"] += 1

    # --- Win rate (approved / all that reached admin review) ---
    reviewed = [p for p in all_proposals if p.status in ("approved", "rejected")]
    approved = [p for p in all_proposals if p.status == "approved"]
    win_rate = round(len(approved) / len(reviewed) * 100, 1) if reviewed else 0.0

    # --- Avg response time: created_at → submitted_at (hours) ---
    response_times = []
    for p in all_proposals:
        if p.submitted_at and p.created_at:
            # Make both tz-aware for safe subtraction
            submitted = p.submitted_at.replace(tzinfo=timezone.utc) if p.submitted_at.tzinfo is None else p.submitted_at
            created   = p.created_at.replace(tzinfo=timezone.utc)   if p.created_at.tzinfo is None   else p.created_at
            delta_hours = (submitted - created).total_seconds() / 3600
            if delta_hours >= 0:
                response_times.append(delta_hours)

    avg_response_hours = round(sum(response_times) / len(response_times), 1) if response_times else 0.0

    # --- Proposals created per month (last 6 months) ---
    monthly: dict[str, int] = defaultdict(int)
    for p in all_proposals:
        if p.created_at:
            key = p.created_at.strftime("%b %Y")   # e.g. "Jan 2025"
            monthly[key] += 1

    # Sort chronologically and take last 6 months
    def month_sort_key(label: str):
        from datetime import datetime as dt
        try:
            return dt.strptime(label, "%b %Y")
        except ValueError:
            return dt.min

    monthly_sorted = sorted(monthly.items(), key=lambda x: month_sort_key(x[0]))[-6:]
    proposals_over_time = [{"month": k, "count": v} for k, v in monthly_sorted]

    # --- Top 5 organizations by tender count ---
    org_counts: dict[str, int] = defaultdict(int)
    for t in all_tenders:
        if t.organization:
            org_counts[t.organization] += 1

    top_orgs = sorted(org_counts.items(), key=lambda x: x[1], reverse=True)[:5]
    top_organizations = [{"organization": k, "tenders": v} for k, v in top_orgs]

    # --- RAG health (how many embeddings stored) ---
    rag_count = db.query(ProposalEmbedding).count()

    return {
        "summary": {
            "total_proposals":   len(all_proposals),
            "total_tenders":     len(all_tenders),
            "approved":          len(approved),
            "win_rate":          win_rate,
            "avg_response_hours": avg_response_hours,
            "rag_embeddings":    rag_count,
        },
        "status_breakdown": [
            {"status": k, "count": v}
            for k, v in status_counts.items()
        ],
        "proposals_over_time": proposals_over_time,
        "top_organizations":   top_organizations,
    }

# ---------------------------------------------------------------------------
# Notifications endpoint
# ---------------------------------------------------------------------------

@app.get("/notifications")
def get_notifications(
    user_id: str = Query(..., description="Clerk user ID of the logged-in client"),
    db: Session = Depends(get_database),
):
    """
    Returns status-change notifications for a specific user.
    Filters proposals by submitted_by = user_id, then returns
    only those that have reached a terminal or notable status:
    approved, rejected, or submitted (pending admin review).

    The frontend polls this every 30 seconds to show a live feed.
    """
    proposals = (
        db.query(Proposal)
        .filter(
            Proposal.submitted_by == user_id,
            Proposal.status.in_(["submitted", "approved", "rejected"]),
        )
        .order_by(Proposal.submitted_at.desc())
        .all()
    )

    notifications = []
    for p in proposals:
        # Pick the most recent relevant timestamp for "time ago" display
        if p.status == "rejected" and p.rejected_at:
            event_time = p.rejected_at
        elif p.submitted_at:
            event_time = p.submitted_at
        else:
            event_time = p.created_at

        # Fetch tender title for human-readable notification text
        tender = db.query(Tender).filter(
            Tender.reference_number == p.reference_number
        ).first()
        tender_title = tender.title if tender else p.reference_number

        notifications.append({
            "reference_number": p.reference_number,
            "tender_title": tender_title,
            "status": p.status,
            "event_time": event_time,
            "submitted_at": p.submitted_at,
            "rejected_at": p.rejected_at,
        })

    return notifications

# ---------------------------------------------------------------------------
# Scheduler job
# ---------------------------------------------------------------------------

async def auto_delete_rejected_proposals():
    db = SessionLocal()
    try:
        cutoff = datetime.now(timezone.utc) - timedelta(days=30)
        old_rejected = db.query(Proposal).filter(
            Proposal.status == "rejected",
            Proposal.rejected_at < cutoff
        ).all()
        for proposal in old_rejected:
            tender = db.query(Tender).filter(
                Tender.reference_number == proposal.reference_number
            ).first()
            if tender:
                tender.proposal_drafted = False
            # Clean up embedding too
            embedding = db.query(ProposalEmbedding).filter(
                ProposalEmbedding.reference_number == proposal.reference_number
            ).first()
            if embedding:
                db.delete(embedding)
            db.delete(proposal)
        db.commit()
    finally:
        db.close()


if __name__ == "__main__":
    uvicorn.run("main:app", host="127.0.0.1", port=8000, reload=True)
