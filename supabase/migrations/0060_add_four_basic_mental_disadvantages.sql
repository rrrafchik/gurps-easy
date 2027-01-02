-- 0060: add four source-verified Basic Set mental disadvantages.
-- Idempotent identity guard; inserts only when all four identities are absent.
begin;

do $$
declare
 v_total integer;
 v_active integer;
 v_homebrew integer;
 v_distinct integer;
 v_valid integer;
begin
 -- Count every matching row, including archived and Homebrew records.
 -- An archived or user-owned row must never silently block canonical insertion.
 select count(*),
        count(*) filter (where archived_at is null),
        count(*) filter (where is_homebrew),
        count(distinct lower(btrim(name_original)))
 into v_total,v_active,v_homebrew,v_distinct
 from public.global_library_entries
 where entry_type='disadvantage'
   and lower(btrim(name_original)) in ('berserk','bully','charitable','chronic depression');

 if v_total=0 then
  raise notice '0060: no canonical identities found; inserting four reviewed Basic Set entries';
 elsif v_total<>4 or v_active<>4 or v_homebrew<>0 or v_distinct<>4 then
  raise exception '0060 aborted: expected four unique active non-Homebrew identities or none; found total %, active %, Homebrew %, identities %',
   v_total,v_active,v_homebrew,v_distinct;
 else
  -- Idempotency is accepted only when the existing rows have the expected
  -- canonical source, page, cost and essential typed mechanics.
  select count(*) into v_valid
  from (
   values
    ('Berserk','124',-10),
    ('Bully','125',-10),
    ('Charitable','125',-15),
    ('Chronic Depression','126',-15)
  ) expected(name_original,source_page,cp_value)
  join public.global_library_entries e
   on e.entry_type='disadvantage'
  and lower(btrim(e.name_original))=lower(expected.name_original)
  and e.archived_at is null
  and e.is_homebrew=false
  and e.source_page=expected.source_page
  and e.cost_mode='fixed'
  and e.base_cost=expected.cp_value
  and e.max_level=1
  and e.rules_data->>'cp_value'=expected.cp_value::text
  and e.rules_data->>'source_status'='verified_text';

  if v_valid<>4 then
   raise exception '0060 aborted: canonical identities exist but one or more rows conflict with expected source/cost/mechanics; manual reconciliation required';
  end if;
  raise notice '0060 skipped: all four canonical entries already exist and pass integrity checks';
  return;
 end if;
end $$;

do $$
begin
 if not exists (
  select 1 from public.global_library_entries
  where entry_type='disadvantage'
    and lower(btrim(name_original)) in ('berserk','bully','charitable','chronic depression')
 ) then
 insert into public.global_library_entries
 (entry_type,name,name_original,summary,description,cost_mode,base_cost,max_level,rules_data,tags,source,source_page,translation_credit,license_note,is_homebrew)
 values
 ('disadvantage','Неистовство','Berserk',
  'При тяжёлом ранении персонаж может впасть в ярость и атаковать источник вреда, не разбирая союзников и противников.',
  'Когда персонаж за одну секунду получает повреждения свыше четверти своих ЕЖ или видит, как такой вред причиняют его близким, он делает проверку самоконтроля. При провале впадает в неистовство и атакует того, кого считает источником вреда. Если у него также есть Вспыльчивость, любой стресс может вызвать Неистовство. Пока персонаж неистовствует, он не подчиняется обычным ограничениям поведения; после победы над противником может повторять проверку, чтобы прийти в себя. Если неистовство продолжается, он может атаковать друзей.',
  'fixed',-10,1,
  '{"kind":"mental","levels":false,"cp_value":-10,"self_control":true,"triggers":["получение за одну секунду повреждений свыше 1/4 ЕЖ","наблюдение аналогичного вреда, причинённого близким"],"failure_behavior":"впадает в неистовство и атакует источник вреда; при продолжении может атаковать друзей","recovery":"после победы над противником — повторная проверка самоконтроля; при отсутствии противников также возможна проверка","interaction":["Bad Temper усиливает/расширяет триггер: любой стресс может вызвать Неистовство"],"source_status":"verified_text"}'::jsonb,
  array['ментальное','самоконтроль','бой','GURPS 4e'],
  'GURPS Basic Set: Characters, Fourth Edition','124','Русское издание GURPS Basic Set: Characters','Краткий пересказ правил; стандартный SC выбирается по общему правилу.',false),

 ('disadvantage','Задира','Bully',
  'Персонаж третирует тех, над кем имеет преимущество, если его не останавливают обстоятельства.',
  'Персонаж любит третировать людей, когда ему это сходит с рук. В зависимости от личности и положения это может быть физическое насилие, словесные оскорбления или издевательства. Проверка самоконтроля нужна, чтобы явно не задирать кого-либо в ситуации, когда этого делать не следует; в обычных обстоятельствах персонаж должен отыгрывать склонность задирать тех, кого может. Большинство людей реагирует на него с -2.',
  'fixed',-10,1,
  '{"kind":"mental","levels":false,"cp_value":-10,"self_control":true,"trigger":"ситуация, в которой персонаж может явно не задирать кого-либо, хотя склонен это делать","failure_behavior":"задирает доступную ему цель","reaction":-2,"source_status":"verified_text"}'::jsonb,
  array['ментальное','самоконтроль','реакция','GURPS 4e'],
  'GURPS Basic Set: Characters, Fourth Edition','125','Русское издание GURPS Basic Set: Characters','Краткий пересказ правил; стандартный SC выбирается по общему правилу.',false),

 ('disadvantage','Филантропия','Charitable',
  'Персонаж считает своим долгом помогать другим, даже когда помощь неразумна или опасна.',
  'Персонаж остро ощущает чужие эмоции и считает обязательным помогать окружающим, даже явным врагам. Проверка самоконтроля требуется в любой ситуации, когда персонаж может оказать помощь или его специально просят о помощи, хотя помогать не следует. При провале он обязан предложить помощь, даже если это нарушает приказ или создаёт риск попасть в ловушку.',
  'fixed',-15,1,
  '{"kind":"mental","levels":false,"cp_value":-15,"self_control":true,"trigger":"возможность помочь или прямая просьба о помощи, когда помогать не следует","failure_behavior":"обязан предложить помощь, несмотря на приказ или риск ловушки","source_status":"verified_text"}'::jsonb,
  array['ментальное','самоконтроль','социальное','GURPS 4e'],
  'GURPS Basic Set: Characters, Fourth Edition','125','Русское издание GURPS Basic Set: Characters','Краткий пересказ правил; стандартный SC выбирается по общему правилу.',false),

 ('disadvantage','Хроническая депрессия','Chronic Depression',
  'Персонаж утратил волю к жизни и с трудом заставляет себя предпринимать что-либо сверх необходимого для выживания.',
  'Персонаж утратил волю к жизни. Проверка самоконтроля нужна, чтобы сделать что-либо помимо минимально необходимого для выживания, а также каждый раз, когда приходится выбирать между двумя или более действиями. При провале персонаж выбирает путь наименьшего сопротивления — обычно остаётся на месте и ничего не делает. При очень низком SC он может оказаться почти неспособен действовать без физического вмешательства другого человека. Если кто-то предлагает ему совместный план, требуется проверка самоконтроля; при провале персонаж соглашается без энтузиазма. По согласованию с Мастером этот недостаток может быть заменён другим недостатком той же стоимости, связанным с низкой самооценкой; также Мастер может назначить его вместо добровольного ментального недостатка при соответствующих обстоятельствах.',
  'fixed',-15,1,
  '{"kind":"mental","levels":false,"cp_value":-15,"self_control":true,"triggers":["любое действие сверх минимально необходимого для выживания","выбор между двумя или более действиями","предложение присоединиться к плану другого персонажа"],"failure_behavior":"выбирает путь наименьшего сопротивления; обычно бездействует; при приглашении соглашается без энтузиазма","source_status":"verified_text","gm_adjudication":true}'::jsonb,
  array['ментальное','самоконтроль','GURPS 4e'],
  'GURPS Basic Set: Characters, Fourth Edition','126','Русское издание GURPS Basic Set: Characters','Краткий пересказ правил; стандартный SC выбирается по общему правилу.',false);
 end if;
end $$;

commit;
