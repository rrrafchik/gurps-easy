-- GE-019.7: give existing characters their first persistent play state.
-- Idempotent backfill; existing rows are never overwritten.

begin;

insert into public.character_states(character_id, campaign_id, current_hp, current_fp)
select c.id, c.campaign_id,
       (c.data#>>'{attributes,st}')::integer,
       (c.data#>>'{attributes,ht}')::integer
  from public.characters c
on conflict (character_id) do nothing;

commit;
