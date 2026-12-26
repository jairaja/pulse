-- Preserve existing hidden translations; require only the eight visible app locales.
create or replace function public.admin_save_announcement(p_id uuid,p_revision integer,p_translations jsonb,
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
    foreach v_language in array array['en','zh-Hans','hi','es','ar','fr','pt','ru'] loop
      if not(p_translations ? v_language) then
        raise exception using errcode='22023',message='Review all eight visible language translations before publishing.';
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
notify pgrst,'reload schema';
