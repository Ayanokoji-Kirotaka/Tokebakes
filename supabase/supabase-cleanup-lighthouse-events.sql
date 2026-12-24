-- =====================================================================
-- One-off cleanup: site events written by Claude's Lighthouse runs
-- against PRODUCTION (R-1 follow-up, 2026-12-24)
-- =====================================================================
-- What happened: a test-runner bug sent Lighthouse page loads to the live
-- Supabase instead of the local mock. Each load was a fresh browser, so a
-- fresh session id, and it only looked: page_view, menu_view and
-- product_view events. No clicks, so no add_to_cart / order_now (the
-- "Most loved" ranking was never affected). The loads happened in three
-- windows (UTC):
--   C-1: 2026-12-23 23:53:27 - 2026-12-24 00:03:27   (with C-1's second run)
--   C-1: 2026-12-24 10:28:02 - 10:42:51               (27 loads in all)
--   R-1: 2026-12-24 13:11:54 - 13:33:25               (26 loads)
--
-- What this deletes, and nothing else: rows of public.site_events that
--   * are page_view, menu_view or product_view, AND
--   * belong to a session whose EVERY event (ever) is one of those three
--     names, falls inside one of the windows (1 minute margin each side),
--     and spans at most 2 minutes from first to last event.
-- A real visitor who added to cart, ordered, searched, or came back at any
-- other time is never touched. A real visitor who opened one or two pages
-- inside those exact minutes and did nothing else would look the same as
-- a Lighthouse load: look at step 2's list before deleting. Step 1 tells
-- you if the table stores a user agent, which settles it (step 3, option).
--
-- Run each step on its own in the Supabase SQL editor (select it, then
-- Run). Steps 0-2 only read. Step 4 deletes, guarded by the count.
-- =====================================================================


-- ---------------------------------------------------------------------
-- Step 0. The columns of site_events (does it store a user agent?)
-- ---------------------------------------------------------------------
SELECT column_name, data_type
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'site_events'
ORDER BY ordinal_position;


-- ---------------------------------------------------------------------
-- Step 1. How many rows would be removed (the number to check)
-- ---------------------------------------------------------------------
WITH windows (t0, t1) AS (
  VALUES
    (timestamptz '2026-12-23 23:52:27+00', timestamptz '2026-12-24 00:04:27+00'),
    (timestamptz '2026-12-24 10:27:02+00', timestamptz '2026-12-24 10:43:51+00'),
    (timestamptz '2026-12-24 13:10:54+00', timestamptz '2026-12-24 13:34:25+00')
),
sessions AS (
  SELECT
    se.session_id,
    COUNT(*) AS events,
    MIN(se.created_at) AS first_at,
    MAX(se.created_at) AS last_at,
    BOOL_AND(se.event_name IN ('page_view', 'menu_view', 'product_view')) AS only_views,
    BOOL_AND(EXISTS (
      SELECT 1 FROM windows w WHERE se.created_at BETWEEN w.t0 AND w.t1
    )) AS all_in_windows
  FROM public.site_events se
  WHERE se.session_id IS NOT NULL
  GROUP BY se.session_id
),
lighthouse_sessions AS (
  SELECT session_id
  FROM sessions
  WHERE only_views
    AND all_in_windows
    AND last_at - first_at <= interval '2 minutes'
)
SELECT
  COUNT(*) AS rows_to_delete,
  COUNT(DISTINCT se.session_id) AS sessions,
  COUNT(*) FILTER (WHERE se.event_name = 'page_view') AS page_views,
  COUNT(*) FILTER (WHERE se.event_name = 'menu_view') AS menu_views,
  COUNT(*) FILTER (WHERE se.event_name = 'product_view') AS product_views
FROM public.site_events se
JOIN lighthouse_sessions ls ON ls.session_id = se.session_id
WHERE se.event_name IN ('page_view', 'menu_view', 'product_view');
-- Expect roughly 53 sessions (one per Lighthouse load).


-- ---------------------------------------------------------------------
-- Step 2. The rows themselves, to look over
-- ---------------------------------------------------------------------
WITH windows (t0, t1) AS (
  VALUES
    (timestamptz '2026-12-23 23:52:27+00', timestamptz '2026-12-24 00:04:27+00'),
    (timestamptz '2026-12-24 10:27:02+00', timestamptz '2026-12-24 10:43:51+00'),
    (timestamptz '2026-12-24 13:10:54+00', timestamptz '2026-12-24 13:34:25+00')
),
sessions AS (
  SELECT
    se.session_id,
    MIN(se.created_at) AS first_at,
    MAX(se.created_at) AS last_at,
    BOOL_AND(se.event_name IN ('page_view', 'menu_view', 'product_view')) AS only_views,
    BOOL_AND(EXISTS (
      SELECT 1 FROM windows w WHERE se.created_at BETWEEN w.t0 AND w.t1
    )) AS all_in_windows
  FROM public.site_events se
  WHERE se.session_id IS NOT NULL
  GROUP BY se.session_id
),
lighthouse_sessions AS (
  SELECT session_id
  FROM sessions
  WHERE only_views
    AND all_in_windows
    AND last_at - first_at <= interval '2 minutes'
)
SELECT se.created_at, se.event_name, se.page_path, se.session_id, se.source, se.metadata
FROM public.site_events se
JOIN lighthouse_sessions ls ON ls.session_id = se.session_id
WHERE se.event_name IN ('page_view', 'menu_view', 'product_view')
ORDER BY se.created_at;
-- Lighthouse loads came in bursts: the same page path three times in a
-- row, a few seconds apart, each with its own session id.


-- ---------------------------------------------------------------------
-- Step 3 (only if step 0 listed a user agent column, e.g. user_agent).
-- Add this line to the lighthouse_sessions WHERE in steps 1, 2 and 4,
-- after "AND last_at - first_at <= interval '2 minutes'", so only
-- sessions with a Lighthouse / headless browser user agent are removed:
--
--     AND session_id IN (
--       SELECT session_id FROM public.site_events
--       WHERE user_agent ~* '(HeadlessChrome|Chrome-Lighthouse|Lighthouse)'
--     )
--
-- (Use the column's real name if it differs.) Re-run step 1 and compare.
-- ---------------------------------------------------------------------


-- ---------------------------------------------------------------------
-- Step 4. Delete (same selection as step 1). Type step 1's rows_to_delete
-- into "expected" first. The block deletes only if exactly that many rows
-- match; otherwise it stops with an error and nothing is removed. Left at
-- 0 it removes nothing, so running the whole file by accident is safe.
-- ---------------------------------------------------------------------
DO $cleanup$
DECLARE
  expected integer := 0;  -- <- step 1's rows_to_delete
  removed integer;
BEGIN
  WITH windows (t0, t1) AS (
    VALUES
      (timestamptz '2026-12-23 23:52:27+00', timestamptz '2026-12-24 00:04:27+00'),
      (timestamptz '2026-12-24 10:27:02+00', timestamptz '2026-12-24 10:43:51+00'),
      (timestamptz '2026-12-24 13:10:54+00', timestamptz '2026-12-24 13:34:25+00')
  ),
  sessions AS (
    SELECT
      se.session_id,
      MIN(se.created_at) AS first_at,
      MAX(se.created_at) AS last_at,
      BOOL_AND(se.event_name IN ('page_view', 'menu_view', 'product_view')) AS only_views,
      BOOL_AND(EXISTS (
        SELECT 1 FROM windows w WHERE se.created_at BETWEEN w.t0 AND w.t1
      )) AS all_in_windows
    FROM public.site_events se
    WHERE se.session_id IS NOT NULL
    GROUP BY se.session_id
  ),
  lighthouse_sessions AS (
    SELECT session_id
    FROM sessions
    WHERE only_views
      AND all_in_windows
      AND last_at - first_at <= interval '2 minutes'
  )
  DELETE FROM public.site_events se
  USING lighthouse_sessions ls
  WHERE se.session_id = ls.session_id
    AND se.event_name IN ('page_view', 'menu_view', 'product_view');

  GET DIAGNOSTICS removed = ROW_COUNT;
  IF removed <> expected THEN
    RAISE EXCEPTION 'Matched % rows, expected %: nothing was deleted.', removed, expected;
  END IF;
  RAISE NOTICE 'Deleted % Lighthouse event rows.', removed;
END
$cleanup$;
