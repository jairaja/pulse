-- Public localized Announcements with a bounded, revisioned change feed and private read state.
create table private.announcements (
  id uuid primary key default gen_random_uuid(),
  revision integer not null default 1 check (revision > 0),
  status text not null default 'draft' check (status in ('draft','published')),
  translations jsonb not null default '{}'::jsonb check (jsonb_typeof(translations) = 'object'),
  starts_at timestamptz not null default clock_timestamp(),
  ends_at timestamptz,
  visible boolean not null default false,
  public_sequence bigint,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  check (ends_at is null or ends_at > starts_at)
);
create table private.announcement_changes (
  sequence bigint generated always as identity primary key,
  announcement_id uuid not null,
  payload jsonb,
  changed_at timestamptz not null default clock_timestamp()
);
create index announcement_changes_latest on private.announcement_changes(announcement_id,sequence desc);
create table private.announcement_reads (
  user_id uuid not null references auth.users(id) on delete cascade,
  announcement_id uuid not null references private.announcements(id) on delete cascade,
  read_revision integer not null check (read_revision >= 0),
  updated_at timestamptz not null default clock_timestamp(),
  primary key(user_id,announcement_id)
);
create table private.announcement_audit (
  id bigint generated always as identity primary key,
  announcement_id uuid not null,
  revision integer not null,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null,
  reason text not null,
  created_at timestamptz not null default clock_timestamp()
);
alter table private.announcements enable row level security;
alter table private.announcement_changes enable row level security;
alter table private.announcement_reads enable row level security;
alter table private.announcement_audit enable row level security;
revoke all on private.announcements,private.announcement_changes,private.announcement_reads,private.announcement_audit from public,anon,authenticated;

create function private.assert_announcement_admin() returns void
language plpgsql security definer set search_path='' as $$
begin
  perform private.assert_current_session();
  perform pg_catalog.pg_advisory_xact_lock_shared(pg_catalog.hashtextextended('community-role-admin',0));
  if not exists(select 1 from private.community_roles r join auth.users u on u.id=r.user_id
    where r.user_id=auth.uid() and r.role='admin' and u.email_confirmed_at is not null) then
    raise exception using errcode='42501',message='Admin access is required.';
  end if;
end $$;

create function private.capture_announcement_change() returns trigger
language plpgsql security definer set search_path='' as $$
declare v_payload jsonb; v_sequence bigint;
begin
  -- Writers and the first read page share a commit fence: sequence order is commit order.
  perform pg_catalog.pg_advisory_xact_lock(75759003);
  if tg_op='DELETE' then
    if old.public_sequence is not null then
      insert into private.announcement_changes(announcement_id) values(old.id);
    end if;
    return old;
  end if;
  new.visible:=new.status='published' and new.starts_at<=clock_timestamp()
    and (new.ends_at is null or new.ends_at>clock_timestamp());
  if new.visible and (tg_op='INSERT' or not old.visible or new.revision<>old.revision
      or new.translations is distinct from old.translations or new.starts_at<>old.starts_at
      or new.ends_at is distinct from old.ends_at) then
    v_payload:=jsonb_build_object('id',new.id,'revision',new.revision,'published_at',new.starts_at,
      'expires_at',new.ends_at,'translations',new.translations);
    insert into private.announcement_changes(announcement_id,payload) values(new.id,v_payload) returning sequence into v_sequence;
    new.public_sequence:=v_sequence;
  elsif tg_op='UPDATE' and old.visible and not new.visible then
    insert into private.announcement_changes(announcement_id) values(new.id) returning sequence into v_sequence;
    new.public_sequence:=v_sequence;
  end if;
  return new;
end $$;
create trigger announcement_change before insert or update or delete on private.announcements
for each row execute function private.capture_announcement_change();

create function private.refresh_announcement_visibility() returns void
language plpgsql security definer set search_path='' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(75759003);
  update private.announcements set visible=not visible
  where visible is distinct from (status='published' and starts_at<=clock_timestamp()
    and (ends_at is null or ends_at>clock_timestamp()));
end $$;

create function public.sync_announcements(p_language text default 'en',p_cursor bigint default 0,
  p_until bigint default null,p_limit integer default 50,p_start bigint default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_until bigint; v_start bigint:=coalesce(p_start,p_cursor); v_items jsonb; v_last bigint; v_has_more boolean;
begin
  if auth.uid() is not null then perform private.assert_current_session(); end if;
  if p_language is null or p_language not in ('en','zh-Hans','hi','es','ar','fr','bn','pt','ru','ur')
    or p_cursor is null or p_cursor<0 or v_start<0 or v_start>p_cursor or p_limit is null or p_limit not between 1 and 100 then
    raise exception using errcode='22023',message='Invalid announcement cursor or language.';
  end if;
  perform private.refresh_announcement_visibility();
  select coalesce(max(sequence),0) into v_until from private.announcement_changes;
  if p_until is not null then
    if p_until<0 or p_until>v_until or p_cursor>p_until then
      raise exception using errcode='22023',message='Refresh Announcements to continue.';
    end if;
    v_until:=p_until;
  elsif p_cursor>v_until then
    raise exception using errcode='22023',message='Refresh Announcements to continue.';
  end if;
  -- Coalesce repeated edits to one event per announcement within the pinned watermark.
  -- The immutable log preserves page correctness when updates commit between page requests.
  with latest as (
    select distinct on(c.announcement_id) c.* from private.announcement_changes c
    where c.sequence<=v_until order by c.announcement_id,c.sequence desc
  ), selected as (
    select c.* from latest c left join private.announcements a on a.id=c.announcement_id
    where c.sequence>p_cursor and (v_start>0 or (c.payload is not null and a.visible
      and a.starts_at<=clock_timestamp() and (a.ends_at is null or a.ends_at>clock_timestamp())))
    order by c.sequence limit p_limit+1
  ), projected as (
    select c.sequence,c.announcement_id,
      case when c.payload is not null and a.visible and a.starts_at<=clock_timestamp()
        and (a.ends_at is null or a.ends_at>clock_timestamp()) then
        jsonb_build_object('action','upsert','sequence',c.sequence,'id',c.announcement_id,
          'revision',c.payload->'revision','published_at',c.payload->'published_at','expires_at',c.payload->'expires_at',
          'language',p_language,'fallback',not (c.payload->'translations' ? p_language),
          'title',coalesce(c.payload->'translations'->p_language->>'title',c.payload->'translations'->'en'->>'title'),
          'body',coalesce(c.payload->'translations'->p_language->>'body',c.payload->'translations'->'en'->>'body'))
      else jsonb_build_object('action','remove','sequence',c.sequence,'id',c.announcement_id) end as item
    from selected c left join private.announcements a on a.id=c.announcement_id
  ), numbered as (
    select *,row_number() over(order by sequence) as n from projected
  ) select coalesce(jsonb_agg(item order by sequence) filter(where n<=p_limit),'[]'::jsonb),
      max(sequence) filter(where n<=p_limit),coalesce(bool_or(n>p_limit),false)
    into v_items,v_last,v_has_more from numbered;
  return jsonb_build_object('items',v_items,'until',v_until,'start',v_start,'cursor',case when v_has_more then v_last else v_until end,
    'next_cursor',case when v_has_more then v_last else null end,'server_time',clock_timestamp());
end $$;
revoke all on function public.sync_announcements(text,bigint,bigint,integer,bigint) from public,anon,authenticated;
grant execute on function public.sync_announcements(text,bigint,bigint,integer,bigint) to anon,authenticated;

create function public.announcement_read_states(p_ids uuid[] default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  perform private.assert_current_session();
  if p_ids is null or cardinality(p_ids)>1000 then raise exception using errcode='22023',message='Too many announcements.'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'read_revision',coalesce(r.read_revision,0))),'[]'::jsonb)
    from private.announcements a left join private.announcement_reads r on r.announcement_id=a.id and r.user_id=auth.uid()
    where a.id=any(p_ids) and a.status='published' and a.starts_at<=clock_timestamp()
      and (a.ends_at is null or a.ends_at>clock_timestamp()));
end $$;
create function public.set_announcement_read(p_id uuid,p_revision integer,p_read boolean,p_expected_user uuid) returns void
language plpgsql security definer set search_path='' as $$
declare v_revision integer;
begin
  if p_expected_user is distinct from auth.uid() then raise exception using errcode='42501',message='Account changed. Refresh and try again.'; end if;
  perform private.assert_current_session();
  select revision into v_revision from private.announcements where id=p_id and status='published'
    and starts_at<=clock_timestamp() and (ends_at is null or ends_at>clock_timestamp()) for share;
  if not found or v_revision<>p_revision or p_read is null then
    raise exception using errcode='22023',message='This announcement changed. Refresh before marking it.';
  end if;
  insert into private.announcement_reads(user_id,announcement_id,read_revision)
    values(auth.uid(),p_id,case when p_read then p_revision else 0 end)
    on conflict(user_id,announcement_id) do update set read_revision=excluded.read_revision,updated_at=clock_timestamp();
end $$;
revoke all on function public.announcement_read_states(uuid[]),public.set_announcement_read(uuid,integer,boolean,uuid) from public,anon,authenticated;
grant execute on function public.announcement_read_states(uuid[]),public.set_announcement_read(uuid,integer,boolean,uuid) to authenticated;

create function public.admin_save_announcement(p_id uuid,p_revision integer,p_translations jsonb,
  p_starts_at timestamptz,p_ends_at timestamptz,p_publish boolean,p_reason text,p_expected_user uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_existing private.announcements%rowtype; v_id uuid:=coalesce(p_id,gen_random_uuid()); v_language text; v_value jsonb;
begin
  if p_expected_user is distinct from auth.uid() then raise exception using errcode='42501',message='Account changed. Refresh and try again.'; end if;
  perform private.assert_announcement_admin();
  perform pg_catalog.pg_advisory_xact_lock(75759003);
  if p_revision is null or p_revision<0 or p_publish is null or p_starts_at is null
    or (p_ends_at is not null and p_ends_at<=p_starts_at) or p_reason is null or length(btrim(p_reason)) not between 5 and 1000
    or p_translations is null or jsonb_typeof(p_translations)<>'object' or octet_length(p_translations::text)>200000 then
    raise exception using errcode='22023',message='Enter valid announcement text, dates and an audit reason.';
  end if;
  for v_language,v_value in select key,value from jsonb_each(p_translations) loop
    if v_language not in ('en','zh-Hans','hi','es','ar','fr','bn','pt','ru','ur') or jsonb_typeof(v_value)<>'object'
      or jsonb_typeof(v_value->'title') is distinct from 'string' or jsonb_typeof(v_value->'body') is distinct from 'string'
      or length(btrim(v_value->>'title')) not between 1 and 160 or length(btrim(v_value->>'body')) not between 1 and 4000 then
      raise exception using errcode='22023',message='Every provided translation needs a title and body.';
    end if;
  end loop;
  if p_publish then
    foreach v_language in array array['en','zh-Hans','hi','es','ar','fr','bn','pt','ru','ur'] loop
      if not(p_translations ? v_language) then
        raise exception using errcode='22023',message='Review all ten language translations before publishing.';
      end if;
    end loop;
    if p_ends_at is not null and p_ends_at<=clock_timestamp() then
      raise exception using errcode='22023',message='A published announcement must not already be expired.';
    end if;
  end if;
  select * into v_existing from private.announcements where id=v_id for update;
  if (found and v_existing.revision<>p_revision) or (not found and p_revision<>0) then
    raise exception using errcode='40001',message='This announcement changed. Refresh before saving.';
  end if;
  if p_publish and not exists(select 1 from private.announcements where id=v_id and status='published')
    and (select count(*) from private.announcements where status='published')>=1000 then
    raise exception using errcode='22023',message='Archive an older announcement before publishing another.';
  end if;
  insert into private.announcements(id,revision,status,translations,starts_at,ends_at,created_by,updated_by)
    values(v_id,1,case when p_publish then 'published' else 'draft' end,p_translations,p_starts_at,p_ends_at,auth.uid(),auth.uid())
    on conflict(id) do update set revision=private.announcements.revision+1,status=excluded.status,
      translations=excluded.translations,starts_at=excluded.starts_at,ends_at=excluded.ends_at,
      updated_by=auth.uid(),updated_at=clock_timestamp();
  insert into private.announcement_audit(announcement_id,revision,actor_id,action,reason)
    select id,revision,auth.uid(),case when p_publish then 'publish' when v_existing.status='published' then 'withdraw' else 'save_draft' end,btrim(p_reason)
    from private.announcements where id=v_id;
  return (select jsonb_build_object('id',id,'revision',revision,'status',status) from private.announcements where id=v_id);
end $$;
create function public.admin_list_announcements() returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  perform private.assert_announcement_admin();
  return (select coalesce(jsonb_agg(to_jsonb(a)-'created_by'-'updated_by'),'[]'::jsonb)
    from (select * from private.announcements order by updated_at desc,id limit 100) a);
end $$;
revoke all on function public.admin_save_announcement(uuid,integer,jsonb,timestamptz,timestamptz,boolean,text,uuid),public.admin_list_announcements() from public,anon,authenticated;
grant execute on function public.admin_save_announcement(uuid,integer,jsonb,timestamptz,timestamptz,boolean,text,uuid),public.admin_list_announcements() to authenticated;
revoke all on function private.assert_announcement_admin(),private.capture_announcement_change(),private.refresh_announcement_visibility() from public,anon,authenticated;
notify pgrst,'reload schema';
