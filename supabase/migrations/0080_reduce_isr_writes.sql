-- 0080_reduce_isr_writes.sql
--
-- Cut Vercel ISR write usage (Hobby plan: 200K writes / month).
--
-- Root cause: the seeded infra jobs ran far too often and the purge job
-- invalidated the WHOLE site:
--   auto_cache_purge     every 30 min  -> revalidatePath("/", "layout")
--   auto_sitemap_update  every 15 min  -> 7 sitemap routes per run
-- Every invalidation forced each page to be re-rendered and re-written to
-- the ISR cache on its next visit.
--
-- Pages themselves now revalidate every 24 h (see src/lib/cache-config.ts)
-- and admin saves already purge exactly what they change, so these jobs only
-- need to run once a day. Only rows still on the ORIGINAL seeded schedule are
-- touched — anything an admin customised is left alone.

update public.automation_jobs
   set schedule_cron = '0 4 * * *',
       next_run_at   = null
 where key = 'auto_cache_purge'
   and schedule_cron = '*/30 * * * *';

update public.automation_jobs
   set schedule_cron = '0 3 * * *',
       next_run_at   = null
 where key = 'auto_sitemap_update'
   and schedule_cron = '*/15 * * * *';

-- CDN purge webhook: same cadence as the cache purge (no-op unless a
-- webhook URL is configured).
update public.automation_jobs
   set schedule_cron = '0 4 * * *',
       next_run_at   = null
 where key = 'auto_cdn_cache_purge'
   and schedule_cron = '*/30 * * * *';
