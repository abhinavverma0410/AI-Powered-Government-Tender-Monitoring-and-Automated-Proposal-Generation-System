from pydantic import BaseModel
from sqlalchemy import Column, String, Text, DateTime, Boolean, JSON
from sqlalchemy.sql import func
from core.database import Base


class GenerateRequest(BaseModel):
    reference_number: str


class Tender(Base):
    __tablename__ = "tenders"

    reference_number = Column(String, primary_key=True, index=True)
    title = Column(String, nullable=False)
    organization = Column(String)

    epublished_date = Column(String)
    closing_date = Column(String)
    opening_date = Column(String)
    corrigendum_status = Column(String, default="N/A")

    description = Column(Text)
    source_link = Column(String)
    proposal_drafted = Column(Boolean, default=False)
    created_at = Column(DateTime, default=func.now())


class Proposal(Base):
    __tablename__ = "proposals"

    reference_number = Column(String, primary_key=True, index=True)
    draft_content = Column(Text)
    edited_content = Column(Text)
    status = Column(String, default="draft")

    submitted_by = Column(String)       # stores Clerk user ID
    submitted_at = Column(DateTime)
    created_at = Column(DateTime, default=func.now())
    rejected_at = Column(DateTime, nullable=True)

    # Tracks when admin last changed the status (approved/rejected)
    # Used to show accurate "2 hours ago" in client notifications
    status_updated_at = Column(DateTime, nullable=True)


class ProposalEmbedding(Base):
    """
    Stores Gemini text-embedding-004 vectors for approved proposals.
    Used by the RAG system to find similar past winning proposals.
    """
    __tablename__ = "proposal_embeddings"

    reference_number = Column(String, primary_key=True, index=True)
    embedding = Column(JSON, nullable=False)
    embed_text = Column(Text, nullable=False)
    created_at = Column(DateTime, default=func.now())