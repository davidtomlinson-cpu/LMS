-- OPTIONAL, not yet applied: run the edge function's sync every hour, so gameweeks settle even when nobody opens
-- the app. Without it, results are settled the next time anyone opens the app (it calls sync on load).
create extension if not exists pg_cron;
select cron.schedule('lms-hourly-sync', '7 * * * *', $$
  select net.http_post(
    url := 'https://gbkqldvpacglnjzzbspx.supabase.co/functions/v1/lms-league-data',
    body := '{"action":"sync"}'::jsonb,
    headers := '{"Content-Type":"application/json"}'::jsonb,
    timeout_milliseconds := 60000);
$$);
