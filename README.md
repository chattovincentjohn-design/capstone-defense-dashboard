# Capstone Defense Evaluation and Management System (CDEMS)

Next.js 15 (App Router) · TypeScript · Tailwind v4 · shadcn/ui (Radix) · Supabase (Postgres + Auth + Realtime)

## Install on a computer (desktop shortcut)

CDEMS is an installable web app. In Chrome or Edge, open the site and click **Install CDEMS** on the home
page (or the install icon in the address bar): it adds a desktop and Start-menu shortcut with the SCS seal
and opens in its own window. Alternatively download `/CDEMS.url` and place it on the desktop.

## Run the demo (no database needed)

```bash
npm install
npm run dev        # http://localhost:3000
npm test           # grading engine, blind-grading rules, signatures
```

Demo mode stores data in `localStorage` and syncs between browser tabs, which stands in for Realtime.
Use **"Viewing as"** to switch between Chair, Panelists, Secretary, Adviser, Coordinator, and Proponent.

**Try this:** as *Prof. Gomez*, finish scoring and **Submit Ratings**. Then as *Dr. Ramos* (Chair), score the
individual criteria and submit. Open **Deliberation**, then **Finalize & Lock**. Then as *Engr. Reyes* (Adviser),
resolve revisions, and open the printable Rating Sheet and Minutes. **Reset demo data** is on the home page.

## Group registration (`/register`)

Group leaders register their own project and members on the public **/register** page. In the console's
**Registrations** tab the Coordinator opens or closes registration and sets the registration code that
leaders must enter (signed-out visitors can only call `registration_form_info` and
`submit_group_registration`, and only with the right code).

- **Endorsement required.** The group uploads a digital or scanned copy of its signed endorsement (PDF, JPG
  or PNG, up to 10 MB, private `endorsements` bucket) and must choose its capstone adviser from the CDEMS list.
- **Adviser verifies.** The named adviser sees **Endorsements to verify** on their dashboard and verifies it,
  or returns it with a required comment. The Coordinator can schedule only verified registrations
  (enforced in the database).
- **Comments before actions.** Returning an endorsement, asking for a new one, rejecting, reopening or
  commenting all require a written comment; every action is kept in the registration's history
  (`registration_events`).
- **Registration Status (`/register/status`).** The group signs in with the authorized member's email and the
  group password it set, reads the history and comments, and uploads a corrected endorsement when asked.
- **Schedule defense** opens the schedule form already filled in and creates the group account.

## Group accounts (one per group)

Each capstone group has a single sign-in account held by an **authorized member**. On `/register` the
group leader picks that member and sets the password (stored only as a bcrypt hash, never readable through
the API). When the Coordinator schedules the defense from the registration, `activate_group_account`
creates the account with that password. The **Group Accounts** tab lists one row per group (create, reset
password, disable, delete / switch member). The database allows at most one linked account per group, and
the group account sees every member's grades once the defense is locked.

## Defense requests (`/request-defense`)

A group's account requests its next defense: stage, preferred date, proposed Chair and at least two panel
members (adviser excluded), plus the **required** manuscript PDF (uploaded to the private `manuscripts`
storage bucket, ≤ 25 MB) and abstract (≥ 50 characters). The submit button stays locked until every item
is met, and `submit_defense_request` re-checks all of it. Pending requests appear at the top of
**Defense Schedule**; **Schedule defense** pre-fills the form (the Coordinator confirms or changes the
panel), and `complete_defense_request` then makes the uploaded manuscript and abstract the project's.
Manuscripts are served through short-lived signed links to people who can view the project.

## Group account sign-up (`/group-signup`)

For groups already in CDEMS without an account (e.g. scheduled by hand): one member enters the group
sign-up code (set in **Group Accounts**, separate from the registration code) plus their email and student
number exactly as listed in the group, sets the password and is signed in as the group's account.
Groups that already have an account cannot sign up again (`group_signup` enforces one per group).

## Faculty sign-up (`/signup`)

Faculty create their own account on the public **/signup** page, choosing Panel Member, Defense Chair,
Defense Secretary or Adviser and their own password, then are signed in. The Coordinator opens or closes
sign-up and generates the faculty code in **Faculty Accounts** (separate from the group registration code).
Coordinator and Super Admin roles can never be self-assigned (`faculty_signup` enforces this).

## Super Admin

The **Super Admin** can do everything the Coordinator can, and is the only one who can create, promote,
demote, reset or disable Coordinator (and Super Admin) accounts. Coordinators manage every other account.
The database enforces this (`is_superadmin()`, `can_manage_account()`, `protect_user_role`).

## Coordinator console (`/admin`)

Switch to **Engr. Liza M. Fernandez — Capstone Coordinator** and open *Coordinator console* from the home page.

- **Defense Schedule:** register a project (or pick an existing one), set stage, time (PHT) and venue, and assign
  Chair, panel members and Secretary. The form blocks putting the adviser on their own group's panel,
  listing someone twice, putting the Secretary on the panel, and a second open defense for the same project and stage.
  It warns about panelist, secretary, and room double-booking within a 2-hour slot.
  Edits can't remove a panelist who has already scored. Sessions with scores can't be deleted.
  **Export grades (CSV)** downloads results for all locked defenses.
- **Final Grade Blend:** per stage, set how much the group score and the individual score count toward each
  proponent's final grade (default 30/70 per the JHCSC Capstone Rating Sheet; the two shares must total 100). Each defense keeps the blend it was
  scheduled with, so a change only reaches defenses nobody has scored yet.
- **Faculty Accounts** (live mode): create sign-in accounts (temporary password shown once), change role or
  department, reset a password (signs the person out everywhere), disable or re-enable sign-in. Coordinators can't
  disable or demote themselves.
- **Groups** (`/admin/groups`): each group's proponents (name, student number, email). Add, edit and remove members
  (adding/removing locks once scoring starts), then **Create sign-in accounts** to give every student their own login,
  linked to their group. After the defense is locked a student sees the verdict, comments, minutes and **only their
  own grade**; the database withholds classmates' individual scores. When scheduling a new group, member lines may
  include an email: `Name, Student No., email`.
- **Rubric Configuration:** per stage, add, remove, reorder, and reweight group and individual criteria
  (each section must total 100%). Each session keeps the rubric it was scheduled with. Saving re-applies the
  template only to sessions nobody has scored. A criterion graded in a scored or locked session is never edited
  in place: it is retired and a new version is created, so finished grades never shift.

## Live mode (Supabase)

When `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` are set at build time, the app switches from
the in-browser demo to the shared database: people sign in with email and password, see only what RLS allows,
and get live updates (panel submission status, comments, minutes, the schedule) through Supabase Realtime.
Without those variables the app runs in demo mode as before.

**Set up a new Supabase project**

1. In the SQL Editor, run the files in `supabase/migrations/` in name order, then `supabase/seed.sql` (default rubrics).
2. Create the first Coordinator in **Authentication → Users → Add user** (email + password, "Auto confirm" on),
   then promote it: `update public.users set role = 'admin' where email = 'coordinator@school.edu';`
   Everyone else is added from the app: **Coordinator console → Faculty Accounts** (`/admin/accounts`) creates
   accounts with a one-time temporary password, edits roles and departments, resets passwords and disables sign-in.
   People change their password under their name → **Change password**. To let a proponent see their own defense,
   set `project_members.user_id` to their account.
3. Optional: `supabase/seed_demo.sql` loads the demo projects and defenses (expects the demo accounts to exist).
4. Copy `.env.example` to `.env.local` with the project URL and publishable key; add the same two variables in Vercel.

**Password reset by email** (`/forgot-password`) needs these one-time settings in the Supabase dashboard:

1. **Authentication → URL Configuration**: Site URL `https://capstone-defense-dashboard.vercel.app`; add Redirect URL
   `https://capstone-defense-dashboard.vercel.app/**` (and `http://localhost:3000/**` for local development).
2. **Authentication → Emails → SMTP Settings**: enable custom SMTP (e.g. Gmail with an app password, Resend, Brevo).
   Supabase's built-in sender only delivers to members of your Supabase organization, a few emails per hour.
3. **Authentication → Emails → Templates → Reset Password**: make the link device-independent:
   `<a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery&next=/reset-password">Reset password</a>`
   (the default template also works, but only in the browser where the reset was requested).
4. **Authentication → Sign In / Providers → Email**: turn **off** "Allow new users to sign up". Accounts are created
   by the Coordinator; with working email, open sign-up would let anyone register.

The publishable key is safe in the browser; access is enforced by the RLS policies and RPC checks in the migrations.

## Research Archive link

After a group passes its **final** defense and every mandatory revision is resolved, the Program Chair sees **Research Archive**
on the locked defense and sends the paper to the Capstone Research Archive with one click. The title, abstract, members, adviser
and manuscript go across (separate manuscript parts are joined into one PDF). Each project can be sent once.

Set `ARCHIVE_URL` (e.g. `https://jhcsc-capstone-archive.vercel.app`) and `ARCHIVE_LINK_SECRET` in Vercel. On the archive, set
`CDEMS_LINK_SECRET` to the same value and `CDEMS_FILES_ORIGIN` to this project's Supabase URL. Without them the link stays off.

## Layout

| Path | Purpose |
|---|---|
| `supabase/migrations/` | Enums, tables, RLS (blind grading), RPCs `submit_evaluation`, `finalize_defense`, `resolve_revision`, Realtime publication |
| `src/lib/admin.ts` | Scheduling validation, rubric save/versioning, CSV export (pure functions, unit-tested) |
| `src/components/admin/` | Coordinator console: schedule manager + form, rubric editor |
| `src/lib/grading.ts` | Weighted group/individual scoring (1–5 rating scale: 5=98, 4=93, 3=88.5, 2=85, 1=80; points items as score ÷ max), 30/70 blend, transmutation, variance flags, suggested verdict |
| `src/lib/signature.ts` | SHA-256 e-signatures (same format as the SQL RPCs, so they can be checked in the browser) |
| `src/lib/store.tsx` | Store interface + demo backend; `src/lib/supabase/store.tsx` is the live backend |
| `src/lib/permissions.ts` | Client-side copy of the RLS rules, used to decide what the UI shows |
| `src/components/defense/` | Workspace: header/timer, rubric scorer, comment logger, minutes recorder, deliberation matrix, revision tracker |
| `src/components/print/` | A4 print/PDF templates: Consolidated Rating Sheet, Minutes of the Defense |
