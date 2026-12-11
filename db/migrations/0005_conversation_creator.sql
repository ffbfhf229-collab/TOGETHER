-- The creator of a chat must be able to read the row they just inserted
-- (INSERT … RETURNING, and the member-insert policy that checks created_by)
-- before their own membership row exists.
alter policy conversations_select on public.conversations
  using (app.can_read_conversation(id) or created_by = app.uid() or app.is_system());
