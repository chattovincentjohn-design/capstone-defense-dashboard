-- Double-booking is no longer blocked by the database (the app only shows a warning).
drop trigger if exists defense_sessions_check_booking on public.defense_sessions;
drop trigger if exists panel_assignments_check_booking on public.panel_assignments;
drop function if exists public.check_session_booking();
drop function if exists public.check_assignment_booking();
drop function if exists private.booking_conflict(uuid, timestamptz, uuid[], text);
