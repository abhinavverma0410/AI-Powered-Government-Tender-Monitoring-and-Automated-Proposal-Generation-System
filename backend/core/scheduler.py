import logging
from apscheduler.schedulers.asyncio import AsyncIOScheduler
from apscheduler.triggers.interval import IntervalTrigger
from core.scraper import run_scraper

logger = logging.getLogger(__name__)

async def scraper_job():
    logger.info("Scheduler triggered — starting scraper job...")
    try:
        await run_scraper()
        logger.info("Scraper job completed successfully")
    except Exception as e:
        logger.error(f"Scraper job failed: {e}")

def create_scheduler() -> AsyncIOScheduler:
    scheduler = AsyncIOScheduler()
    scheduler.add_job(
        scraper_job,
        trigger=IntervalTrigger(minutes=30),
        id="scraper_job",
        name="CPPP Tender Scraper",
        max_instances=1,
        replace_existing=True,
    )
    logger.info("Scheduler configured — scraper job added (every 30 minutes)")
    return scheduler

async def run_scraper_now():
    logger.info("Manual scraper trigger called")
    await scraper_job()