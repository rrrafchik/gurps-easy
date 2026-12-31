-- 0054: distinguish an uncommitted creation from a deleted character tombstone.
begin;

create or replace function public.get_character_creation_status(p_idempotency_key uuid)
returns jsonb
language sql
security definer
stable
set search_path = ''
as $lookup$
  select jsonb_build_object(
    'operation_found', true,
    'character_id', op.character_id,
    'character_exists', exists (
      select 1 from public.characters c where c.id = op.character_id
    )
  )
    from public.character_creation_operations op
   where op.actor_id = auth.uid()
     and op.idempotency_key = p_idempotency_key
     and auth.uid() is not null;
$lookup$;

revoke all on function public.get_character_creation_status(uuid) from public, anon;
grant execute on function public.get_character_creation_status(uuid) to authenticated, service_role;

commit;
