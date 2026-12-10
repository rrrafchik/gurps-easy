\set ON_ERROR_STOP on
begin;
\i fixtures.sql

\set owner '{"sub":"11111111-1111-1111-1111-111111111111"}'
\set player '{"sub":"22222222-2222-2222-2222-222222222222"}'
\set guest1 '{"sub":"44444444-4444-4444-4444-444444444444"}'
\set guest2 '{"sub":"55555555-5555-5555-5555-555555555555"}'

-- 1. Создание кампании

select set_config('request.jwt.claims', :'owner', true);

select tests.assert(
  (select role from public.campaign_members
    where campaign_id = :'campaign_id'
      and user_id = '11111111-1111-1111-1111-111111111111') = 'owner',
  'создатель кампании становится владельцем');

select tests.assert(
  (select count(*) from public.campaign_settings where campaign_id = :'campaign_id') = 1,
  'настройки создаются вместе с кампанией');

select tests.assert(
  (select count(*) from public.audit_log
    where campaign_id = :'campaign_id' and action = 'campaign.created') = 1,
  'создание кампании попадает в журнал');

-- 2. Приглашение

select invitation_id as inv1, code as code1
  from public.create_campaign_invitation(:'campaign_id', 'player', interval '7 days', 1)
\gset

select tests.assert(char_length(:'code1') = 10, 'длина кода приглашения — 10 символов');

select tests.assert(:'code1' ~ '^[23456789ABCDEFGHJKMNPQRSTVWXYZ]{10}$',
  'код состоит из символов Crockford Base32');

select tests.assert(
  (select token_hash from public.campaign_invitations where id = :'inv1')
    = sha256(convert_to(:'code1', 'UTF8')),
  'в БД хранится SHA-256 хеш кода');

select tests.assert(
  (select token_hash from public.campaign_invitations where id = :'inv1')
    <> convert_to(:'code1', 'UTF8'),
  'открытый код в БД не хранится');

-- 3. Погашение приглашения

select set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333"}', true);

select tests.assert(
  (select role from public.redeem_campaign_invitation(:'code1')) = 'player',
  'приглашённый получает роль player');

select tests.assert(
  exists (select 1 from public.campaign_members
           where campaign_id = :'campaign_id'
             and user_id = '33333333-3333-3333-3333-333333333333'
             and removed_at is null),
  'приглашённый становится участником');

select tests.assert(
  (select used_count from public.campaign_invitations where id = :'inv1') = 1,
  'счётчик использований увеличивается');

select tests.assert(
  exists (select 1 from public.audit_log
           where campaign_id = :'campaign_id' and action = 'invitation.redeemed'),
  'погашение попадает в журнал');

select tests.assert_raises(
  format('select * from public.redeem_campaign_invitation(%L)', :'code1'),
  'повторное погашение тем же пользователем');

-- 4. Исчерпание лимита

select set_config('request.jwt.claims', :'owner', true);

select invitation_id as inv2, code as code2
  from public.create_campaign_invitation(:'campaign_id', 'player', interval '7 days', 1)
\gset

select set_config('request.jwt.claims', :'guest1', true);
select tests.assert(
  (select role from public.redeem_campaign_invitation(:'code2')) = 'player',
  'одноразовый код принимается один раз');

select set_config('request.jwt.claims', :'guest2', true);
select tests.assert_raises(
  format('select * from public.redeem_campaign_invitation(%L)', :'code2'),
  'исчерпанный код не принимается');

-- 5. Просроченный код

select set_config('request.jwt.claims', :'owner', true);

select invitation_id as inv3, code as code3
  from public.create_campaign_invitation(:'campaign_id', 'player', interval '7 days', 5)
\gset

update public.campaign_invitations
   set created_at = now() - interval '10 days',
       expires_at = now() - interval '1 day'
 where id = :'inv3';

select set_config('request.jwt.claims', :'guest2', true);
select tests.assert_raises(
  format('select * from public.redeem_campaign_invitation(%L)', :'code3'),
  'просроченный код не принимается');

-- 6. Отозванный код

select set_config('request.jwt.claims', :'owner', true);

select invitation_id as inv4, code as code4
  from public.create_campaign_invitation(:'campaign_id', 'player', interval '7 days', 5)
\gset

select public.revoke_campaign_invitation(:'inv4');

select set_config('request.jwt.claims', :'guest2', true);
select tests.assert_raises(
  format('select * from public.redeem_campaign_invitation(%L)', :'code4'),
  'отозванный код не принимается');

-- 7. Роли

select set_config('request.jwt.claims', :'owner', true);
select public.change_member_role(:'campaign_id', '22222222-2222-2222-2222-222222222222', 'gm');

select tests.assert(
  (select role from public.campaign_members
    where campaign_id = :'campaign_id'
      and user_id = '22222222-2222-2222-2222-222222222222') = 'gm',
  'владелец повышает игрока до мастера');

select tests.assert(
  exists (select 1 from public.audit_log
           where campaign_id = :'campaign_id' and action = 'member.role_changed'),
  'смена роли попадает в журнал');

select set_config('request.jwt.claims', :'player', true);
select tests.assert_raises(
  format('select public.change_member_role(%L, %L, %L::public.campaign_role)',
         :'campaign_id', '33333333-3333-3333-3333-333333333333', 'gm'),
  'мастер не может менять роли');

select tests.assert_raises(
  format('select public.create_campaign_invitation(%L, %L::public.campaign_role)',
         :'campaign_id', 'owner'),
  'нельзя пригласить второго владельца');

-- 8. Передача владения

select set_config('request.jwt.claims', :'owner', true);
select public.transfer_campaign_ownership(:'campaign_id', '22222222-2222-2222-2222-222222222222');

select tests.assert(
  (select role from public.campaign_members
    where campaign_id = :'campaign_id'
      and user_id = '22222222-2222-2222-2222-222222222222') = 'owner',
  'новый владелец получает роль owner');

select tests.assert(
  (select role from public.campaign_members
    where campaign_id = :'campaign_id'
      and user_id = '11111111-1111-1111-1111-111111111111') = 'gm',
  'прежний владелец становится мастером');

select tests.assert(
  (select owner_id from public.campaigns where id = :'campaign_id')
    = '22222222-2222-2222-2222-222222222222',
  'campaigns.owner_id обновляется');

select tests.assert_raises(
  format('select public.remove_campaign_member(%L, %L)',
         :'campaign_id', '22222222-2222-2222-2222-222222222222'),
  'владельца нельзя удалить из кампании');

-- 9. Удаление участника

select set_config('request.jwt.claims', :'player', true);
select public.remove_campaign_member(:'campaign_id', '44444444-4444-4444-4444-444444444444');

select tests.assert(
  (select removed_at from public.campaign_members
    where campaign_id = :'campaign_id'
      and user_id = '44444444-4444-4444-4444-444444444444') is not null,
  'удаление участника фиксируется в removed_at');

select tests.assert(
  exists (select 1 from public.audit_log
           where campaign_id = :'campaign_id' and action = 'member.removed'),
  'удаление участника попадает в журнал');

-- 10. Архив

select public.archive_campaign(:'campaign_id');

select tests.assert(
  (select status from public.campaigns where id = :'campaign_id') = 'archived',
  'кампания переходит в архив');

select tests.assert(
  (select archived_at from public.campaigns where id = :'campaign_id') is not null,
  'archived_at заполняется');

select tests.assert_raises(
  format('select public.create_campaign_invitation(%L)', :'campaign_id'),
  'в архивной кампании нельзя создать приглашение');

rollback;
