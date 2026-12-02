-- The Coordinator role is now called "Program Chair" in every message the database shows.
-- Rewrites the text of the functions that mention it (role keys such as 'admin' and
-- 'coordinator' are unchanged).
do $$
declare f record; def text;
begin
  for f in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname in ('public', 'private') and p.prosrc like '%Coordinator%' loop
    def := pg_get_functiondef(f.oid);
    def := replace(def, 'Capstone Coordinator', 'Program Chair');
    def := regexp_replace(def, '\mCoordinators\M', 'Program Chairs', 'g');
    def := regexp_replace(def, '\mCoordinator\M', 'Program Chair', 'g');
    execute def;
  end loop;
end $$;
