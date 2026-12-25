-- =====================================================================
-- Toke Bakes: Realtime for the content_version signal (owner runs this)
-- =====================================================================
-- Re-runnable. Backward-compatible: run it before deploying the code of
-- this round. It never loosens a policy and changes no table, column,
-- key or function.
--
-- What it does: adds public.site_metadata to the supabase_realtime
-- publication, so open pages hear "content_version changed" within about
-- a second instead of polling for it. Realtime applies RLS per listener:
-- the public can only read the content_version row
-- (site_metadata_public_read_signal), so nothing else in the table is
-- sent to visitors.
--
-- Same thing in the dashboard, instead of this file:
--   Database > Publications > supabase_realtime > turn on site_metadata.
-- Also check (it is the default): Project Settings > Realtime >
-- "Allow public access" stays ON. The site joins a public channel with
-- the anon key; until this is set up the site keeps polling.
-- =====================================================================

DO $do$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    RAISE EXCEPTION 'Publication supabase_realtime not found. Nothing was changed: turn Realtime on in the dashboard (Database > Publications) and send me this message.';
  END IF;

  IF EXISTS (SELECT 1 FROM pg_publication_tables
             WHERE pubname = 'supabase_realtime'
               AND schemaname = 'public' AND tablename = 'site_metadata') THEN
    RAISE NOTICE 'site_metadata is already in supabase_realtime. Nothing to do.';
  ELSIF (SELECT puballtables FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    RAISE NOTICE 'supabase_realtime publishes all tables already. Nothing to do.';
  ELSE
    ALTER PUBLICATION supabase_realtime ADD TABLE public.site_metadata;
    RAISE NOTICE 'site_metadata added to supabase_realtime.';
  END IF;
END
$do$;

-- =====================================================================
-- CHECK (read-only): expect one row: supabase_realtime | public | site_metadata
-- and the public read policy still limited to key = 'content_version'.
-- =====================================================================
SELECT pubname, schemaname, tablename
FROM pg_publication_tables
WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'site_metadata';

SELECT policyname, roles, cmd, qual
FROM pg_policies
WHERE schemaname = 'public' AND tablename = 'site_metadata'
ORDER BY policyname;
