import asyncio
import random
import re
import logging
from playwright.async_api import async_playwright, TimeoutError as PlaywrightTimeoutError
from playwright_stealth import Stealth

from core.models import Tender
from core.database import SessionLocal

logger = logging.getLogger(__name__)

TARGET_URL = "https://gem.gov.in/cppp"
HEADLESS = True

# Column map indices matching the Indian CPPP portal DOM structure
COL_CLOSING      = 0
COL_TITLE_LINK   = 3
COL_ORGANIZATION = 4
COL_CORRIGENDUM  = 5

def _extract_date_from_text(text: str) -> str | None:
    if not text:
        return None
    patterns = [
        r"\d{2}-[A-Za-z]{3,9}-\d{4}\s+\d{2}:\d{2}:\d{2}\s+[A-Z]{2}",
        r"\d{4}[/\-]\d{2}[/\-]\d{2}",
    ]
    for pattern in patterns:
        matched = re.search(pattern, text)
        if matched:
            return matched.group(0).strip()
    return None

async def _get_cell_text(row, col_index: int) -> str:
    try:
        return (await row.locator("td").nth(col_index).inner_text()).strip()
    except Exception:
        return ""

async def _dump_row_structure(row) -> None:
    try:
        debug = await row.evaluate("""row => {
            return Array.from(row.querySelectorAll('td')).map((td, i) => ({
                index: i,
                className: td.className,
                text: td.innerText.trim().slice(0, 80)
            }));
        }""")
        print("Row column dump (first row):")
        for col in debug:
            print(f"   [{col['index']}] class='{col['className']}' | '{col['text']}'")
    except Exception as e:
        print(f"Could not dump row structure: {e}")

async def scrape_tender_description(source_link: str) -> str:
    """
    CPPP source links directly download the summary PDF. 
    Returns a clean placeholder matching your description schema block.
    """
    return "Detailed scope of work, technical specifications, eligibility benchmarks, and BoQ schedules are available inside the official tender announcement document."

async def scrape_tenders() -> list[Tender]:
    attempt = 0
    base_delay = 2

    async with async_playwright() as p:
        browser = await p.chromium.launch(
            headless=HEADLESS,
            args=[
                "--disable-blink-features=AutomationControlled",
                "--no-sandbox",
                "--disable-dev-shm-usage",
                "--window-size=1280,800",
            ],
        )

        while True:
            attempt += 1
            context = None

            try:
                print(f"Playwright attempt {attempt}")
                context = await browser.new_context(
                    user_agent="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
                    viewport={"width": 1280, "height": 800},
                    locale="en-IN",
                    timezone_id="Asia/Kolkata",
                )

                page = await context.new_page()
                stealth = Stealth()
                await stealth.apply_stealth_async(page)

                response = await page.goto(TARGET_URL, wait_until="domcontentloaded", timeout=60000)
                print(f"   Response status: {response.status}")

                await page.wait_for_load_state("networkidle", timeout=30000)
                
                await page.wait_for_selector("div.table-responsive table.table tbody tr, table tbody tr", timeout=30000)
                await page.wait_for_timeout(random.randint(800, 1500))

                rows = await page.locator("div.table-responsive table.table tbody tr").all()
                print(f"Found {len(rows)} rows")

                if not rows:
                    await context.close()
                    print("No rows found. Retrying...")
                    await asyncio.sleep(base_delay * (2 ** min(attempt - 1, 5)))
                    continue

                await _dump_row_structure(rows[0])
                tenders: list[Tender] = []

                for row in rows:
                    try:
                        title_node = row.locator("td").nth(COL_TITLE_LINK).locator("a").first
                        href = await title_node.get_attribute("href")

                        if not href:
                            continue

                        title = (await title_node.inner_text()).strip()
                        link = f"https://gem.gov.in{href}" if href.startswith("/") else href

                        # Isolate fallback or structured unique reference tracking tokens
                        reference_number = href.rstrip("/").split("/")[-1].replace(".pdf", "")
                        if not reference_number or "javascript" in href:
                            text_extract = re.search(r"([A-Z0-9]{4,}\/[0-9]{4,}\/[0-9]{4,})", title)
                            reference_number = text_extract.group(0).replace("/", "-") if text_extract else f"IND-{random.randint(100000,999999)}"

                        closing_date = await _get_cell_text(row, COL_CLOSING)
                        epublished_date = await _get_cell_text(row, 1)
                        opening_date = await _get_cell_text(row, 2)
                        
                        org_raw = await _get_cell_text(row, COL_ORGANIZATION)
                        organization = org_raw if org_raw else "Not specified"

                        corrigendum_status = await _get_cell_text(row, COL_CORRIGENDUM) or "N/A"

                        print(f"   ref={reference_number} | org='{organization}' | closes='{closing_date}'")

                        tenders.append(
                            Tender(
                                reference_number=reference_number,
                                title=title,
                                source_link=link,
                                organization=organization,
                                epublished_date=epublished_date,
                                closing_date=closing_date,
                                opening_date=opening_date,
                                corrigendum_status=corrigendum_status,
                                proposal_drafted=False,
                                description=""
                            )
                        )
                    except Exception as row_err:
                        print(f"   Skipping row — {row_err}")
                        continue

                await context.close()
                if tenders:
                    print(f"Scraper collected {len(tenders)} tender(s)")
                    return tenders
                else:
                    print("No tenders extracted. Retrying...")
            
            except PlaywrightTimeoutError as e:
                print(f"   Timeout on attempt {attempt}: {e}")
            except Exception as e:
                print(f"   Unexpected error on attempt {attempt}: {e}")
            finally:
                if context:
                    try:
                        await context.close()
                    except Exception:
                        pass

            delay = base_delay * (2 ** min(attempt - 1, 5)) + random.uniform(0, 1)
            print(f"   Retrying in {delay:.1f} seconds...")
            await asyncio.sleep(delay)

def sync_tenders_with_db(scraped_tenders: list[Tender], db) -> None:
    scraped_refs = {t.reference_number for t in scraped_tenders}
    existing_tenders = db.query(Tender).all()
    existing_refs = {t.reference_number for t in existing_tenders}

    for tender in existing_tenders:
        if tender.reference_number not in scraped_refs:
            if not tender.proposal_drafted:
                print(f"Removing stale tender: {tender.reference_number}")
                db.delete(tender)
            else:
                print(f"Keeping tender {tender.reference_number} — proposal exists")

    for tender in scraped_tenders:
        if tender.reference_number not in existing_refs:
            db.add(tender)
            print(f"Added new tender: {tender.reference_number} — {tender.title}")
        else:
            existing = db.query(Tender).filter(Tender.reference_number == tender.reference_number).first()
            if existing and existing.corrigendum_status != tender.corrigendum_status:
                existing.corrigendum_status = tender.corrigendum_status
                print(f"Updated corrigendum status for: {tender.reference_number}")

    db.commit()
    print("Database sync complete")

async def run_scraper() -> None:
    print("=== Scraper run started ===")
    tenders = await scrape_tenders()

    if not tenders:
        print("No tenders scraped — skipping DB sync")
        return

    db = SessionLocal()
    try:
        existing_refs = {t.reference_number for t in db.query(Tender).all()}

        for tender in tenders:
            if tender.reference_number not in existing_refs:
                print(f"Fetching description for: {tender.reference_number}")
                tender.description = await scrape_tender_description(tender.source_link)

        sync_tenders_with_db(tenders, db)
    finally:
        db.close()
    print("=== Scraper run complete ===")