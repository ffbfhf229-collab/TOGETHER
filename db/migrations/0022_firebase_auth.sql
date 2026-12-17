-- Additive: existing local accounts/sessions and hashes stay intact. Production
-- Firebase mode never authenticates an unlinked local account or links by email.
alter table public.users add column firebase_uid text unique;
alter table public.sessions add column firebase_session text;

create function app.guard_firebase_identity() returns trigger
language plpgsql as $$
begin
  if not app.is_system() and new.firebase_uid is distinct from old.firebase_uid then
    raise exception 'authentication identity can only be changed by the account service' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger firebase_identity_guard before update on public.users
for each row execute function app.guard_firebase_identity();
