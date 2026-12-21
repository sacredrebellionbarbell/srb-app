begin;
create or replace function public.shift_workout_dates(anchor text, original_date date, end_date date, target_date date, preview jsonb default null)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  w public.workouts%rowtype;
  planned jsonb;
  moved integer;
begin
  if not public.srb_profile_is_coach() then raise exception 'Coach access required'; end if;
  if end_date < original_date or target_date = original_date or end_date - original_date > 366 then
    raise exception 'Choose a different workout date and an original cycle end within one year';
  end if;
  if preview is not null then lock table public.workouts in share row exclusive mode; end if;
  select * into w from public.workouts where id::text = anchor and date = original_date;
  if not found or w.track is null or w.private_track_id is not null or w.assigned_athlete_id is not null then
    raise exception 'Reopen the original group workout before shifting its track';
  end if;
  with candidates as (
    select x.id, x.title, x.date, x.date + (target_date - original_date) as new_date
    from public.workouts x where x.track = w.track and x.date between original_date and end_date
      and x.private_track_id is null and x.assigned_athlete_id is null
  )
  select jsonb_agg(jsonb_build_object('id', c.id, 'title', c.title, 'date', c.date, 'new_date', c.new_date,
    'conflict', exists(select 1 from public.workouts x where x.track = w.track and x.date = c.new_date
      and x.private_track_id is null and x.assigned_athlete_id is null
      and not exists(select 1 from candidates m where m.id = x.id)))
    order by c.date, c.id) into planned from candidates c;
  if preview is null then return planned; end if;
  if preview <> planned then raise exception 'Schedule changed. Preview the shift again'; end if;
  if exists(select 1 from jsonb_array_elements(planned) p where (p->>'conflict')::boolean) then
    raise exception 'Resolve the date conflicts before shifting this track';
  end if;
  update public.workouts x set date = (p->>'new_date')::date
  from jsonb_array_elements(planned) p where x.id::text = p->>'id';
  get diagnostics moved = row_count;
  if moved <> jsonb_array_length(planned) then raise exception 'Not all dates could be updated'; end if;
  return planned;
end;
$$;
revoke all on function public.shift_workout_dates(text,date,date,date,jsonb) from public;
grant execute on function public.shift_workout_dates(text,date,date,date,jsonb) to authenticated;
commit;
