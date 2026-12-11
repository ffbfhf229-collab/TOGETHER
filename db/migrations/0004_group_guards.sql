-- Defence in depth for groups: even if an API bug passed the wrong values,
-- members can't make themselves owners, skip private-community approval,
-- take over clubs, or overfill an event.

-- ─── Community membership ───────────────────────────────────────────────────
create or replace function app.guard_community_member() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_owner uuid;
  v_visibility text;
  v_is_mod boolean;
begin
  if app.is_system() or app.ctx() = 'cli' then
    return new;
  end if;
  select owner_id, visibility into v_owner, v_visibility from public.communities where id = new.community_id;
  select exists (
    select 1 from public.community_members
     where community_id = new.community_id and user_id = app.uid() and status = 'active' and role in ('owner', 'moderator')
  ) into v_is_mod;
  if tg_op = 'INSERT' and new.user_id = app.uid() and not v_is_mod then
    if new.role = 'owner' and v_owner is not distinct from new.user_id then
      new.status := 'active';
      return new;
    end if;
    new.role := 'member';
    new.status := case when v_visibility = 'private' then 'pending' else 'active' end;
    new.muted_until := null;
  end if;
  if tg_op = 'UPDATE' and new.role = 'owner' and old.role <> 'owner' then
    -- Ownership moves only together with communities.owner_id (transfer by the owner).
    if coalesce(app.community_role(new.community_id), '') <> 'owner' and not app.is_staff() then
      raise exception 'only the owner can transfer ownership' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
create trigger community_members_guard before insert or update on public.community_members
  for each row execute function app.guard_community_member();

-- ─── Club membership and ownership ──────────────────────────────────────────
create or replace function app.guard_club_member() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_owner uuid;
begin
  if app.is_system() or app.ctx() = 'cli' or app.is_staff() then
    return new;
  end if;
  select owner_id into v_owner from public.clubs where id = new.club_id;
  if new.role = 'owner' and v_owner is distinct from new.user_id then
    raise exception 'club ownership is assigned through verification' using errcode = '42501';
  end if;
  if new.role = 'manager' and (tg_op = 'INSERT' or old.role <> 'manager')
     and coalesce(app.club_role(new.club_id), '') <> 'owner' then
    raise exception 'only the club owner can appoint managers' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger club_members_guard before insert or update on public.club_members
  for each row execute function app.guard_club_member();

create or replace function app.guard_club_owner() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.owner_id is distinct from old.owner_id and not (app.is_system() or app.ctx() = 'cli' or app.is_staff()) then
    raise exception 'club ownership can only be changed by staff' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger clubs_owner_guard before update of owner_id on public.clubs
  for each row execute function app.guard_club_owner();

-- ─── Event capacity (race-safe: the event row is locked) ────────────────────
create or replace function app.guard_event_participant() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_max integer;
  v_status text;
  v_count integer;
begin
  if new.status <> 'registered' or app.is_system() then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.status = 'registered' then
    return new;
  end if;
  select max_participants, status into v_max, v_status from public.events where id = new.event_id for update;
  if v_status is distinct from 'scheduled' then
    raise exception 'event_closed' using errcode = 'P0001';
  end if;
  if v_max is not null then
    select count(*) into v_count from public.event_participants
     where event_id = new.event_id and status = 'registered' and user_id <> new.user_id;
    if v_count >= v_max then
      raise exception 'event_full' using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;
create trigger event_participants_guard before insert or update on public.event_participants
  for each row execute function app.guard_event_participant();

-- Housekeeping indexes used by the maintenance job.
create index if not exists voice_participants_seen_idx on public.voice_participants (last_seen_at);
create index if not exists voice_signals_created_idx on public.voice_signals (created_at);
create index if not exists club_verifications_purge_idx on public.club_verifications (decided_at) where documents_purged_at is null;
