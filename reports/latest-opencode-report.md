# Отчёт — GE-027.11: восстановлена синхронизация всех шести записей 0059

Предыдущий patch ошибочно ограничил 0059 двумя записями. Проверка уже существующего curated seed показала, что все шесть исходных записей имеют `source_status=verified_text`. Поэтому Bad Smell, Code of Honor, Cold-Blooded и Lunacy возвращены в migration 0059.

Обновляются: Clueless (B126), Colorblindness (B127), Bad Smell (B124), Code of Honor (B127), Cold-Blooded (B127), Lunacy (B143).

Сохранены custom pricing rubric Code of Honor, оба температурных порога Cold-Blooded, все четыре фазы Lunacy и корректный perfume reaction penalty Bad Smell. Автоматическое вычисление лунных фаз не вводится до утверждения календарной модели.

Migration commit: `62687948ccb44e128bbde523a81b08063fac7e32`, blob `445ebe7f3dbfe3d2adc44035f6f4c7296a8e02af`.
Inventory block 36: `bfada1392bc7b8a97789ae42a39b6de095aa3a44`.
Diary entry №80: `6e4d940e205276c4a5a04bed60031e7b1fb76e79`.

CI queued на момент обновления. Live Supabase не менялась.
