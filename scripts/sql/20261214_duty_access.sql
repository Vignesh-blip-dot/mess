-- One-time upgrade for the deployed mess schema only. Rehearse with ROLLBACK in place of COMMIT.
-- The private archive preserves function definitions. The original selection history stays private.
begin;
set local lock_timeout = '3s';
create table mess_role_internal.duty_restore_20261214 (signature text primary key, ddl text not null);
revoke all on mess_role_internal.duty_restore_20261214 from public, anon, authenticated, service_role;
alter table mess_role_internal.duty_restore_20261214 enable row level security;
do $migration$
declare r record; f regprocedure; original text; changed text; target text;
begin
  for r in select * from (values
    ('public.coordinator_access_level(uuid)','74858e328e40eb47b209bf42f2fec103'),
    ('mess_role_internal.duty_for_date(date)','e21a00bd618e69301c10542a24ecb0d2'),
    ('public.record_mess_batch(uuid,text,date,jsonb,text,text,text)','92ea1b25624e86d14ce9ce8d74d187be'),
    ('public.update_daily_usage(uuid,date,jsonb,text,text,text)','ff35b6a1833ba747afe3d1c64f7e1182'),
    ('public.get_designated_editor(date)','67b703296cd42bd430e5393e3c1d7227'),
    ('public.set_designated_editor(date,uuid,uuid)','2b8021623390fafd058dbbef960fbe9b'),
    ('mess_role_internal.designated_can_edit(uuid,date)','f5f4f341359b8e857a59a9bbc3a46df2')
  ) as t(sig,h) loop
    f := r.sig::regprocedure;
    if (select md5(prosrc) from pg_proc where oid=f) is distinct from r.h then raise exception 'Unexpected definition %',r.sig; end if;
    original := pg_get_functiondef(f);
    insert into mess_role_internal.duty_restore_20261214 values(r.sig,original);
    if r.sig like '%designated%' then continue; end if;
    if r.sig like '%duty_for_date%' then
      changed := replace(original,'mess_role_internal.designated_can_edit(auth.uid(),p_date)', 'exists (select 1 from public.coordinator_assignments a where a.user_id=auth.uid() and v_today between a.duty_start_date and a.duty_end_date and p_date between a.duty_start_date and a.duty_end_date)');
    elsif r.sig like '%coordinator_access_level%' then
      changed := replace(original,$old$mess_role_internal.designated_can_edit(p_user_id,(now() AT TIME ZONE 'Asia/Kolkata')::date)$old$,$new$mess_role_internal.duty_for_date((now() AT TIME ZONE 'Asia/Kolkata')::date)='edit'$new$);
    else
      target := 'select * into v_profile from public.profiles where id = v_user;';
      changed := replace(original,target,target || $guard$
  if v_profile.role = 'coordinator' and mess_role_internal.duty_for_date(p_usage_date) is distinct from 'edit' then
    raise exception 'This date is outside your current duty assignment.' using errcode='42501';
  end if;$guard$);
    end if;
    if changed=original or changed ilike '%designated_can_edit%' then raise exception 'No safe replacement for %',r.sig; end if;
    execute changed;
  end loop;
end $migration$;
drop function public.set_designated_editor(date,uuid,uuid) restrict;
drop function public.get_designated_editor(date) restrict;
drop function mess_role_internal.designated_can_edit(uuid,date) restrict;
do $checks$
declare p record; actual text; expected text; today_ist date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if exists(select 1 from pg_proc where pronamespace in ('public'::regnamespace,'mess_role_internal'::regnamespace) and prosrc ilike '%designated%') then raise exception 'Remaining references'; end if;
  for p in select id,active,role from public.profiles loop
    perform set_config('request.jwt.claim.sub',p.id::text,true);
    expected := case when p.active is not true then 'none' when p.role='admin' then 'edit' when p.role='coordinator' and exists(select 1 from public.coordinator_assignments where user_id=p.id and today_ist between duty_start_date and duty_end_date) then 'edit' else 'view' end;
    actual := public.coordinator_access_level(p.id);
    if actual is distinct from expected or public.coordinator_access_level(gen_random_uuid()) is distinct from 'none' then raise exception 'Access check failed'; end if;
    if p.role='coordinator' and (mess_role_internal.duty_for_date(today_ist+1)='edit' or mess_role_internal.duty_for_date(date_trunc('month',today_ist)::date-1)='edit') then raise exception 'Date check failed'; end if;
  end loop;
end $checks$;
notify pgrst,'reload schema';
commit;
