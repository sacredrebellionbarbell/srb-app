begin;
create table if not exists public.challenge_tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) between 1 and 120),
  cadence text not null check (cadence in ('daily','weekly','monthly','once')),
  points integer not null check (points between 1 and 10000),
  starts_on date not null,
  ends_on date not null check (ends_on >= starts_on)
);
create table if not exists public.challenge_completions (
  task_id uuid references public.challenge_tasks on delete cascade,
  athlete_id uuid references public.profiles on delete cascade,
  period_start date not null,
  primary key (task_id, athlete_id, period_start)
);
alter table public.challenge_tasks enable row level security;
alter table public.challenge_completions enable row level security;
grant select, insert on public.challenge_tasks to authenticated;
grant select on public.challenge_completions to authenticated;
revoke insert, update, delete on public.challenge_completions from authenticated, anon;

create or replace function public.challenge_can_play()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = auth.uid()
    and (role = 'coach' or membership_type in ('Class Access','Both','Founding Membership')));
$$;
revoke all on function public.challenge_can_play() from public;
grant execute on function public.challenge_can_play() to authenticated;

create policy "Challenge task access" on public.challenge_tasks for select to authenticated
using (public.challenge_can_play());
create policy "Coach creates challenge tasks" on public.challenge_tasks for insert to authenticated
with check (exists (select 1 from public.profiles where id = auth.uid() and role = 'coach'));
create policy "Read own challenge completions" on public.challenge_completions for select to authenticated
using (athlete_id = auth.uid() and public.challenge_can_play());

create or replace function public.challenge_period(cadence text, starts_on date, today date)
returns date language sql immutable set search_path = '' as $$
  select case cadence when 'once' then starts_on when 'weekly' then date_trunc('week', today::timestamp)::date
    when 'monthly' then date_trunc('month', today::timestamp)::date else today end;
$$;

create or replace function public.complete_challenge_task(task uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare today date := (now() at time zone 'America/Chicago')::date;
begin
  if not public.challenge_can_play() then raise exception 'Challenge access required'; end if;
  insert into public.challenge_completions (task_id, athlete_id, period_start)
  select id, auth.uid(), public.challenge_period(cadence, starts_on, today)
  from public.challenge_tasks where id = task and today between starts_on and ends_on
  on conflict do nothing;
  if not found and not exists (select 1 from public.challenge_tasks where id = task and today between starts_on and ends_on)
    then raise exception 'This task is not active'; end if;
end;
$$;
revoke all on function public.complete_challenge_task(uuid) from public;
grant execute on function public.complete_challenge_task(uuid) to authenticated;

create or replace function public.challenge_standings(from_date date, through_date date)
returns table (athlete_id uuid, athlete_name text, points bigint)
language sql stable security definer set search_path = '' as $$
  select p.id, coalesce(nullif(p.name,''), 'Athlete'), sum(t.points)
  from public.challenge_completions c join public.challenge_tasks t on t.id = c.task_id
  join public.profiles p on p.id = c.athlete_id
  where public.challenge_can_play() and t.starts_on = from_date and t.ends_on = through_date
  group by p.id order by sum(t.points) desc, p.name, p.id;
$$;
revoke all on function public.challenge_standings(date,date) from public;
grant execute on function public.challenge_standings(date,date) to authenticated;
commit;
