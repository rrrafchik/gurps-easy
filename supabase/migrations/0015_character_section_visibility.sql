-- 0015_character_section_visibility.sql
-- GE-018: per-section visibility toggles for character sheets.
-- Visibility is presentation metadata; all sections are open for existing/new characters.

begin;

alter table public.characters
  add column visible_sections jsonb not null default
    '{"general":true,"attributes":true,"skills":true,"advantages":true,"disadvantages":true,"combat":true,"equipment":true,"notes":true}'::jsonb;

alter table public.characters
  add constraint characters_visible_sections_valid
  check (
    jsonb_typeof(visible_sections) = 'object'
    and visible_sections ?& array['general','attributes','skills','advantages','disadvantages','combat','equipment','notes']
    and jsonb_typeof(visible_sections->'general') = 'boolean'
    and jsonb_typeof(visible_sections->'attributes') = 'boolean'
    and jsonb_typeof(visible_sections->'skills') = 'boolean'
    and jsonb_typeof(visible_sections->'advantages') = 'boolean'
    and jsonb_typeof(visible_sections->'disadvantages') = 'boolean'
    and jsonb_typeof(visible_sections->'combat') = 'boolean'
    and jsonb_typeof(visible_sections->'equipment') = 'boolean'
    and jsonb_typeof(visible_sections->'notes') = 'boolean'
  );

grant select (visible_sections) on public.characters to authenticated;
grant update (visible_sections) on public.characters to authenticated;

create or replace function public.bump_character_version()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.name, new.concept, new.data)
     is distinct from
     (old.name, old.concept, old.data) then
    new.version := old.version + 1;
  end if;
  new.updated_at := now();
  return new;
end
$$;

revoke execute on function public.bump_character_version()
  from public, anon, authenticated;

commit;
