begin;
create or replace function public.expire_free_trials()
returns bigint language sql set search_path = '' as $$
  with converted as (
    update public.profiles p set membership_type = 'Lead'
    where p.membership_type = 'Free Trial' and p.role is distinct from 'coach'
      and (coalesce(p.trial_started_at, p.created_at) <= now() - interval '336 hours'
        or 3 <=
          (select count(distinct s.class_id) from public.class_signups s
           join public.classes c on c.id = s.class_id
           where s.athlete_id = p.id and s.checkin_time is not null
             and not coalesce(s.is_247_checkin, false) and not coalesce(c.is_247, false)
             and s.signed_up_at >= coalesce(p.trial_started_at, p.created_at))
          + (select count(distinct s.instance_id) from public.instance_signups s
             join public.class_instances i on i.id = s.instance_id
             join public.classes c on c.id = i.class_id
             where s.athlete_id = p.id and s.checkin_time is not null and not coalesce(c.is_247, false)
               and s.signed_up_at >= coalesce(p.trial_started_at, p.created_at)))
    returning p.id
  )
  select count(*) from converted;
$$;
revoke all on function public.expire_free_trials() from public, anon, authenticated;
grant execute on function public.expire_free_trials() to service_role;
commit;
