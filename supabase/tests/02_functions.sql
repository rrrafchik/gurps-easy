\set ON_ERROR_STOP on
begin;
\i fixtures.sql

\set owner '{"sub":"11111111-1111-1111-1111-111111111111"}'
\set player '{"sub":"22222222-2222-2222-2222-222222222222"}'
\set stranger '{"sub":"33333333-3333-3333-3333-333333333333"}'
\set guest1 '{"sub":"44444444-4444-4444-4444-444444444444"}'
\set guest2 '{"sub":"55555555-5555-5555-5555-555555555555"}'
\set gm1 '{"sub":"66666666-6666-6666-6666-666666666666"}'
\set gm2 '{"sub":"77777777-7777-7777-7777-777777777777"}'
\set guest3 '{"sub":"88888888-8888-8888-8888-888888888888"}'

-- 1. Создание кампании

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

select tests.assert(
  (select count(*) from public.campaign_members
    where campaign_id = :'campaign_id'
      and role = 'gm' and removed_at is null) = 2,
  'в фикстуре два независимых мастера');

select tests.assert(
  (select role from public.campaign_members
    where campaign_id = :'campaign_id'
      and user_id = '22222222-2222-2222-2222-222222222222') = 'player',
  'в фикстуре игрок остаётся игроком');

-- 2. Матрица ролей приглашений (аудит GE-004-AUD-01)

select set_config('request.jwt.claims', :'owner', true);

select invitation_id as owner_player_inv, code as owner_player_code
  from public.create_campaign_invitation(:'campaign_id', 'player', interval '7 days', 1)
\gset
select tests.assert(:'owner_player_code' is not null, 'владелец приглашает игрока');

select invitation_id as owner_gm_inv, code as owner_gm_code
  from public.create_campaign_invitation(:'campaign_id', 'gm', interval '7 days', 1)
\gset
select tests.assert(:'owner_gm_code' is not null, 'владелец приглашает мастера');

select tests.assert_raises(
  format('select public.create_campaign_invitation(%L, %L::public.campaign_role)', :'campaign_id', 'owner'),
  '22023',
  'владелец не может пригласить второго владельца');

select set_config('request.jwt.claims', :'gm1', true);

select invitation_id as gm_player_inv, code as gm_player_code
  from public.create_campaign_invitation(:'campaign_id', 'player', interval '7 days', 1)
\gset
select tests.assert(:'gm_player_code' is not null, 'мастер приглашает игрока');

select tests.assert_raises(
  format('select public.create_campaign_invitation(%L, %L::public.campaign_role)', :'campaign_id', 'gm'),
  '42501',
  'мастер не может пригласить мастера');

select tests.assert_raises(
  format('select public.create_campaign_invitation(%L, %L::public.campaign_role)', :'campaign_id', 'owner'),
  '22023',
  'мастер не может пригласить владельца');

select tests.assert_raises(
  format('select public.create_campaign_invitation(%L, %L::public.campaign_role)', :'campaign_id', 'gm'),
  '42501',
  'прямой RPC-вызов не обходит ограничение роли мастера');

select set_config('request.jwt.claims', :'player', true);

select tests.assert_raises(
  format('select public.create_campaign_invitation(%L)', :'campaign_id'),
  '42501',
  'игрок не может создавать приглашения');

select tests.assert_raises(
  format('select public.create_campaign_invitation(%L, %L::public.campaign_role)', :'campaign_id', 'player'),
  '42501',
  'игрок не может пригласить игрока');

-- 3. Жизненный цикл приглашения

select set_config('request.jwt.claims', :'owner', true);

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

select set_config('request.jwt.claims', :'guest1', true);

select tests.assert(
  (select role from public.redeem_campaign_invitation(:'code1')) = 'player',
  'приглашённый получает роль player');

select tests.assert(
  exists (select 1 from public.campaign_members
           where campaign_id = :'campaign_id'
             and user_id = '44444444-4444-4444-4444-444444444444'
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
  'P0001',
  'исчерпанный код не принимается повторно');

-- 3.1 Лимит использований

select set_config('request.jwt.claims', :'owner', true);

select invitation_id as inv2, code as code2
  from public.create_campaign_invitation(:'campaign_id', 'player', interval '7 days', 2)
\gset

select set_config('request.jwt.claims', :'guest2', true);
select tests.assert(
  (select role from public.redeem_campaign_invitation(:'code2')) = 'player',
  'многоразовый код принимается первым пользователем');

select set_config('request.jwt.claims', :'guest3', true);
select tests.assert(
  (select role from public.redeem_campaign_invitation(:'code2')) = 'player',
  'многоразовый код принимается вторым пользователем');

select set_config('request.jwt.claims', :'stranger', true);
select tests.assert_raises(
  format('select * from public.redeem_campaign_invitation(%L)', :'code2'),
  'P0001',
  'третий пользователь исчерпанный код не принимает');

-- 3.2 Срок действия

select set_config('request.jwt.claims', :'owner', true);

select invitation_id as inv3, code as code3
  from public.create_campaign_invitation(:'campaign_id', 'player', interval '7 days', 5)
\gset

update public.campaign_invitations
   set created_at = now() - interval '10 days',
       expires_at = now() - interval '1 day'
 where id = :'inv3';

select set_config('request.jwt.claims', :'stranger', true);
select tests.assert_raises(
  format('select * from public.redeem_campaign_invitation(%L)', :'code3'),
  'P0001',
  'просроченный код не принимается');

-- 3.3 Отзыв

select set_config('request.jwt.claims', :'owner', true);

select invitation_id as inv4, code as code4
  from public.create_campaign_invitation(:'campaign_id', 'player', interval '7 days', 5)
\gset

select public.revoke_campaign_invitation(:'inv4');

select tests.assert(
  (select revoked_at from public.campaign_invitations where id = :'inv4') is not null,
  'отзыв фиксируется в revoked_at');

select tests.assert_raises(
  'select public.revoke_campaign_invitation(gen_random_uuid())',
  '42501',
  'несуществующее приглашение не раскрывает своё отсутствие через RPC');

select set_config('request.jwt.claims', :'stranger', true);
select tests.assert_raises(
  format('select * from public.redeem_campaign_invitation(%L)', :'code4'),
  'P0001',
  'отозванный код не принимается');

-- 3.4 Владелец не погашает свой код

select set_config('request.jwt.claims', :'owner', true);

select invitation_id as inv5, code as code5
  from public.create_campaign_invitation(:'campaign_id', 'player', interval '7 days', 1)
\gset

select tests.assert_raises(
  format('select * from public.redeem_campaign_invitation(%L)', :'code5'),
  'P0001',
  'владелец не может погасить собственное приглашение');

select set_config('request.jwt.claims', :'guest2', true);
select tests.assert_raises(
  format('select * from public.redeem_campaign_invitation(%L)', :'code5'),
  'P0003',
  'действующий участник не может погасить приглашение повторно');

-- 4. Смена ролей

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

select tests.assert_raises(
  format('select public.change_member_role(%L, %L, %L::public.campaign_role)',
         :'campaign_id', '22222222-2222-2222-2222-222222222222', 'owner'),
  '22023',
  'смена роли на владельца запрещена');

select tests.assert_raises(
  format('select public.change_member_role(%L, %L, %L::public.campaign_role)',
         :'campaign_id', '11111111-1111-1111-1111-111111111111', 'player'),
  '42501',
  'владелец не может понизить сам себя');

select tests.assert_raises(
  format('select public.change_member_role(%L, %L, %L::public.campaign_role)',
         :'campaign_id', '33333333-3333-3333-3333-333333333333', 'player'),
  'P0002',
  'нельзя менять роль постороннему');

select set_config('request.jwt.claims', :'gm1', true);

select tests.assert_raises(
  format('select public.change_member_role(%L, %L, %L::public.campaign_role)',
         :'campaign_id', '77777777-7777-7777-7777-777777777777', 'player'),
  '42501',
  'мастер не может менять роли');

-- 5. Удаление участников (аудит GE-004-AUD-04)

select set_config('request.jwt.claims', :'gm1', true);

select public.remove_campaign_member(:'campaign_id', '44444444-4444-4444-4444-444444444444');

select tests.assert(
  (select removed_at from public.campaign_members
    where campaign_id = :'campaign_id'
      and user_id = '44444444-4444-4444-4444-444444444444') is not null,
  'мастер удаляет игрока');

select tests.assert(
  exists (select 1 from public.audit_log
           where campaign_id = :'campaign_id' and action = 'member.removed'),
  'удаление участника попадает в журнал');

select tests.assert_raises(
  format('select public.remove_campaign_member(%L, %L)',
         :'campaign_id', '77777777-7777-7777-7777-777777777777'),
  '42501',
  'мастер не может удалить другого мастера');

select tests.assert_raises(
  format('select public.remove_campaign_member(%L, %L)',
         :'campaign_id', '11111111-1111-1111-1111-111111111111'),
  '42501',
  'мастер не может удалить владельца');

select set_config('request.jwt.claims', :'guest2', true);

select tests.assert_raises(
  format('select public.remove_campaign_member(%L, %L)',
         :'campaign_id', '88888888-8888-8888-8888-888888888888'),
  '42501',
  'игрок не может удалять участников');

select set_config('request.jwt.claims', :'owner', true);

select public.remove_campaign_member(:'campaign_id', '77777777-7777-7777-7777-777777777777');

select tests.assert(
  (select removed_at from public.campaign_members
    where campaign_id = :'campaign_id'
      and user_id = '77777777-7777-7777-7777-777777777777') is not null,
  'владелец удаляет мастера');

select tests.assert_raises(
  format('select public.remove_campaign_member(%L, %L)',
         :'campaign_id', '77777777-7777-7777-7777-777777777777'),
  'P0002',
  'повторное удаление участника отклоняется');

select tests.assert_raises(
  format('select public.remove_campaign_member(%L, %L)',
         :'campaign_id', '11111111-1111-1111-1111-111111111111'),
  '42501',
  'владельца нельзя удалить из кампании');

select public.remove_campaign_member(:'campaign_id', '22222222-2222-2222-2222-222222222222');

select tests.assert(
  (select removed_at from public.campaign_members
    where campaign_id = :'campaign_id'
      and user_id = '22222222-2222-2222-2222-222222222222') is not null,
  'владелец удаляет повышенного игрока');

-- 6. Повторное вступление удалённого участника

select invitation_id as inv6, code as code6
  from public.create_campaign_invitation(:'campaign_id', 'player', interval '7 days', 1)
\gset

select set_config('request.jwt.claims', :'player', true);

select tests.assert(
  (select role from public.redeem_campaign_invitation(:'code6')) = 'player',
  'удалённый участник возвращается по новому коду');

select tests.assert(
  (select removed_at from public.campaign_members
    where campaign_id = :'campaign_id'
      and user_id = '22222222-2222-2222-2222-222222222222') is null,
  'повторное вступление сбрасывает removed_at');

select tests.assert(
  (select used_count from public.campaign_invitations where id = :'inv6') = 1,
  'повторное вступление расходует код');

-- 7. Передача владения

select set_config('request.jwt.claims', :'owner', true);

select public.transfer_campaign_ownership(:'campaign_id', '66666666-6666-6666-6666-666666666666');

select tests.assert(
  (select role from public.campaign_members
    where campaign_id = :'campaign_id'
      and user_id = '66666666-6666-6666-6666-666666666666') = 'owner',
  'новый владелец получает роль owner');

select tests.assert(
  (select role from public.campaign_members
    where campaign_id = :'campaign_id'
      and user_id = '11111111-1111-1111-1111-111111111111') = 'gm',
  'прежний владелец становится мастером');

select tests.assert(
  (select owner_id from public.campaigns where id = :'campaign_id')
    = '66666666-6666-6666-6666-666666666666',
  'campaigns.owner_id обновляется');

select tests.assert(
  exists (select 1 from public.audit_log
           where campaign_id = :'campaign_id' and action = 'campaign.ownership_transferred'),
  'передача владения попадает в журнал');

select set_config('request.jwt.claims', :'gm1', true);

select tests.assert_raises(
  format('select public.transfer_campaign_ownership(%L, %L)',
         :'campaign_id', '33333333-3333-3333-3333-333333333333'),
  'P0002',
  'нельзя передать владение постороннему');

select tests.assert_raises(
  format('select public.remove_campaign_member(%L, %L)',
         :'campaign_id', '66666666-6666-6666-6666-666666666666'),
  '42501',
  'владельца нельзя удалить после передачи');

-- 8. Архив

select public.archive_campaign(:'campaign_id');

select tests.assert(
  (select status from public.campaigns where id = :'campaign_id') = 'archived',
  'кампания переходит в архив');

select tests.assert(
  (select archived_at from public.campaigns where id = :'campaign_id') is not null,
  'archived_at заполняется');

select tests.assert_raises(
  format('select public.create_campaign_invitation(%L)', :'campaign_id'),
  'P0002',
  'в архивной кампании нельзя создать приглашение');

rollback;
