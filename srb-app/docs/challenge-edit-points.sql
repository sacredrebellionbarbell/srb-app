begin;
revoke update on public.challenge_tasks from authenticated, anon;
alter table public.challenge_tasks add column if not exists notes text not null default '' check (length(notes) <= 2000);
grant update (title, points, notes) on public.challenge_tasks to authenticated;
drop policy if exists "Coach edits challenge points" on public.challenge_tasks;
create policy "Coach edits challenge points" on public.challenge_tasks for update to authenticated
using (public.srb_profile_is_coach())
with check (public.srb_profile_is_coach());
commit;
