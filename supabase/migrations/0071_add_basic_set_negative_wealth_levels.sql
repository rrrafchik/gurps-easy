-- 0071: add the three negative Wealth levels as distinct disadvantages.
begin;
insert into public.global_library_entries(entry_type,name,name_original,summary,description,cost_mode,base_cost,max_level,rules_data,tags,source,source_page,translation_credit,license_note,is_homebrew)
select v.* from (values
('disadvantage','Нищий','Dead Broke','У персонажа нет работы, источников дохода, денег или собственности, кроме надетой одежды. Стоимость −25 CP.','У персонажа нет ни работы, ни источников дохода, ни денег, ни собственности помимо надетой на нём одежды. Либо персонаж не может найти работу, либо работы просто нет.','fixed',-25,1,'{"kind":"social","cp_value":-25,"wealth_multiplier":0,"source_status":"verified_text"}'::jsonb,array['социальное','богатство','GURPS 4e']::text[],'GURPS Basic Set: Characters, Fourth Edition','25','Русское издание GURPS Basic Set: Characters','Краткий пересказ правил; не дословный текст.',false),
('disadvantage','Бедный','Poor','Начальное богатство персонажа составляет одну пятую от среднего для общества. Стоимость −15 CP.','Начальное богатство персонажа составляет лишь 1/5 от среднего для данного общества. Некоторые виды работы ему недоступны, и ни одно из доступных мест не оплачивается очень хорошо.','fixed',-15,1,'{"kind":"social","cp_value":-15,"wealth_multiplier":0.2,"source_status":"verified_text"}'::jsonb,array['социальное','богатство','GURPS 4e']::text[],'GURPS Basic Set: Characters, Fourth Edition','25','Русское издание GURPS Basic Set: Characters','Краткий пересказ правил; не дословный текст.',false),
('disadvantage','Небогатый','Struggling','Начальное богатство персонажа составляет половину от среднего для общества. Стоимость −10 CP.','Начальное богатство персонажа составляет лишь 1/2 от среднего для данного общества. Персонажу доступна любая работа, но он не зарабатывает много. Этот уровень подходит, например, студенту XXI века.','fixed',-10,1,'{"kind":"social","cp_value":-10,"wealth_multiplier":0.5,"source_status":"verified_text"}'::jsonb,array['социальное','богатство','GURPS 4e']::text[],'GURPS Basic Set: Characters, Fourth Edition','25','Русское издание GURPS Basic Set: Characters','Краткий пересказ правил; не дословный текст.',false)
) as v(entry_type,name,name_original,summary,description,cost_mode,base_cost,max_level,rules_data,tags,source,source_page,translation_credit,license_note,is_homebrew)
where not exists (
  select 1 from public.global_library_entries e
  where e.entry_type=v.entry_type
    and lower(btrim(e.name_original))=lower(btrim(v.name_original))
);
commit;
