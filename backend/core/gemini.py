import os
import math
import logging
from google import genai
from google.genai import types
from dotenv import load_dotenv

load_dotenv()
logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Embedding helpers
# ---------------------------------------------------------------------------

def _cosine_similarity(a: list[float], b: list[float]) -> float:
    """Pure-Python cosine similarity — no numpy needed."""
    dot = sum(x * y for x, y in zip(a, b))
    mag_a = math.sqrt(sum(x * x for x in a))
    mag_b = math.sqrt(sum(x * x for x in b))
    if mag_a == 0 or mag_b == 0:
        return 0.0
    return dot / (mag_a * mag_b)


async def embed_text(text: str) -> list[float]:
    """
    Calls Gemini text-embedding-004 and returns a 768-dim vector.
    Used both when storing approved proposals and when querying for similar ones.
    """
    api_key = os.getenv("GEMINI_API_KEY")
    if not api_key:
        raise ValueError("GEMINI_API_KEY is missing.")

    client = genai.Client(api_key=api_key)

    try:
        response = await client.aio.models.embed_content(
            model="models/text-embedding-004",
            contents=text,
            config=types.EmbedContentConfig(task_type="RETRIEVAL_DOCUMENT"),
        )
        # SDK returns EmbedContentResponse; values live in .embeddings[0].values
        return response.embeddings[0].values
    except Exception as exc:
        raise RuntimeError(f"Gemini embedding call failed: {exc}") from exc


def build_embed_text(tender_title: str, organization: str, proposal_content: str) -> str:
    """
    Constructs the text that gets embedded for a proposal.
    We embed title + org + first 1500 chars of the final content so the
    vector captures both the context (what tender) and quality (how it was written).
    """
    snippet = proposal_content[:1500].strip()
    return f"Tender: {tender_title}\nOrganization: {organization}\n\n{snippet}"


def find_similar_proposals(
    query_embedding: list[float],
    stored_embeddings: list[dict],  # list of {reference_number, embedding, embed_text}
    top_k: int = 2,
    min_similarity: float = 0.5,
) -> list[dict]:
    """
    Computes cosine similarity between the query and every stored embedding.
    Returns top_k results above min_similarity threshold, sorted by score desc.

    min_similarity=0.5 means we only inject context if there's a reasonably
    similar past proposal — avoids injecting irrelevant examples.
    """
    scored = []
    for entry in stored_embeddings:
        score = _cosine_similarity(query_embedding, entry["embedding"])
        if score >= min_similarity:
            scored.append({**entry, "score": score})

    scored.sort(key=lambda x: x["score"], reverse=True)
    return scored[:top_k]


# ---------------------------------------------------------------------------
# Prompt builders
# ---------------------------------------------------------------------------

def build_proposal_prompt(tender: dict, similar_proposals: list[dict] | None = None) -> str:
    """
    Builds the Gemini generation prompt.
    If similar_proposals is provided (RAG context), injects them as examples
    so the model can learn tone, structure, and terminology from past wins.
    """

    # RAG context block — only included when we have relevant past proposals
    rag_block = ""
    if similar_proposals:
        examples = []
        for i, prop in enumerate(similar_proposals, 1):
            examples.append(
                f"--- Approved Proposal Example {i} "
                f"(similarity: {prop['score']:.2f}) ---\n{prop['embed_text']}"
            )
        rag_block = f"""
--- APPROVED PAST PROPOSALS (learn from these) ---
The following are real proposals that were previously approved.
Study their structure, tone, and depth. Your new draft should match
or exceed this quality level.

{"".join(examples)}

--- END OF PAST PROPOSALS ---
"""

    return f"""
You are an expert proposal writer for an Indian government contracting firm specializing in public procurement and CPPP guidelines.

Your task is to write a professional bid proposal response for the following tender.
{rag_block}
--- TENDER DETAILS ---
Title: {tender['title']}
Reference Number: {tender['reference_number']}
Organization: {tender['organization']}
e-Published Date: {tender['epublished_date']}
Closing Date: {tender['closing_date']}
Tender Opening Date: {tender['opening_date']}
Corrigendum Status: {tender['corrigendum_status']}
Description: {tender['description']}
Source: {tender['source_link']}

--- INSTRUCTIONS ---
Start the proposal EXACTLY with this formatted header. You MUST leave a blank line between each of these header lines so they render properly in Markdown:

[Your Company Name]

Bid Proposal Response Tender Reference: {tender['reference_number']}

Title: {tender['title']} Organization: {tender['organization']}

Closing Date: {tender['closing_date']}

---

Then, write a structured proposal draft with the following sections:

1. Executive Summary
    - Brief overview of our response and why we are the right fit for this department

2. Understanding of Requirements
    - Demonstrate we understand what the government is asking for in the scope of work

3. Proposed Methodology
    - How we will deliver the work, step by step, aligned with state norms

4. Relevant Experience
    - Placeholder section noting where past public sector experience would be inserted

5. Compliance Statement
    - Confirm we meet all terms, technical evaluation conditions, and corrigendum items

6. Pricing Placeholder
    - Note that detailed financial commercial schedules (BoQ) will be uploaded separately via the portal

Keep the tone professional and formal. Use Indian formal English terminology where appropriate.
Do not invent specific facts — use placeholders where real data would go.
{"If past proposal examples were provided above, match their quality and adapt their strongest phrasings to this new context." if similar_proposals else ""}
"""


# ---------------------------------------------------------------------------
# Main generation function
# ---------------------------------------------------------------------------

async def generate_proposal_draft(
    tender: dict,
    stored_embeddings: list[dict] | None = None,
) -> str:
    """
    Generates a proposal draft using Gemini.

    If stored_embeddings is passed, performs RAG:
      1. Embeds the current tender's title + org as the query.
      2. Finds the top-k most similar approved proposals.
      3. Injects them into the prompt as examples.

    If no stored_embeddings (or none are similar enough), falls back
    to the original plain prompt — so nothing breaks if the embeddings
    table is empty.
    """
    api_key = os.getenv("GEMINI_API_KEY")
    if not api_key:
        raise ValueError("GEMINI_API_KEY is missing. Please set it in your .env file.")

    client = genai.Client(api_key=api_key)

    # RAG retrieval step
    similar_proposals = None
    if stored_embeddings:
        try:
            query_text = f"Tender: {tender['title']}\nOrganization: {tender['organization']}"
            query_embedding = await embed_text(query_text)
            similar_proposals = find_similar_proposals(query_embedding, stored_embeddings)

            if similar_proposals:
                logger.info(
                    f"RAG: found {len(similar_proposals)} similar approved proposal(s) "
                    f"for tender {tender.get('reference_number')} "
                    f"(top score: {similar_proposals[0]['score']:.2f})"
                )
            else:
                logger.info(
                    f"RAG: no sufficiently similar proposals found for "
                    f"{tender.get('reference_number')} — using plain prompt"
                )
        except Exception as e:
            # RAG failure must never block generation — degrade gracefully
            logger.warning(f"RAG retrieval failed, falling back to plain prompt: {e}")
            similar_proposals = None

    prompt = build_proposal_prompt(tender, similar_proposals)

    logger.info(f"Requesting draft from Gemini for tender: {tender.get('reference_number')}")

    try:
        response = await client.aio.models.generate_content(
            model="gemini-2.5-flash",
            contents=prompt,
            config=types.GenerateContentConfig(
                temperature=0.7,
                max_output_tokens=8192,
            ),
        )
    except Exception as exc:
        raise RuntimeError(f"Gemini API call failed: {exc}") from exc

    if not response.text or response.text.strip() == "":
        raise RuntimeError(
            "Gemini returned an empty response. The prompt may have triggered a safety filter."
        )

    logger.info(f"Draft generated — {len(response.text)} characters")
    return response.text