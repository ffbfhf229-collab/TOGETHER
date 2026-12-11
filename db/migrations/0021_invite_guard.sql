-- 0021 · Invitations in the community membership guard
--
-- Same trigger as 0004, with one change: joining a private community is
-- active straight away when an owner or moderator invited the member (see
-- 0020_invites). Everything else is unchanged.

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
    -- Private communities need approval, unless an owner or moderator (still in
    -- that role) invited this member: that invitation is the approval.
    new.status := case
      when v_visibility = 'private' and not exists (
        select 1 from public.invites i
          join public.community_members cm on cm.community_id = i.target_id and cm.user_id = i.inviter_id
         where i.target_type = 'community' and i.target_id = new.community_id and i.invitee_id = new.user_id
           and cm.status = 'active' and cm.role in ('owner', 'moderator'))
      then 'pending' else 'active' end;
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
