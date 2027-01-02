# Отчёт — GE-027.11: наполнение общей библиотеки Basic Set

## Преимущества — seed перенесён полностью

Curated advantages seed содержит 120 записей. Все 120 записей покрыты миграциями 0072–0077, шестью пакетами по 20:

- 0072: 360° Vision, Absolute Direction, Absolute Timing, Acute Senses, Affliction, Allies, Amphibious, Animal Empathy, Brachiator, Channeling, Clairsentience, Danger Sense, Daredevil, Dark Vision, Rapid Healing, Rapier Wit, Alternate Identity, Ambidexterity, Binding, Breath-Holding.
- 0073: Catfall, Combat Reflexes, Common Sense, Discriminatory Hearing, Discriminatory Smell, Discriminatory Taste, Doesn't Breathe, Doesn't Eat or Drink, Doesn't Sleep, Eidetic Memory, Fearlessness, Fit, Flexibility, Hard to Subdue, Hermaphromorph, High Manual Dexterity, High Pain Threshold, Higher Purpose, Hyperspectral Vision, Illuminated.
- 0074: Improved G-Tolerance, Indomitable, No Blood, No Brain, No Eyes, No Head, No Neck, No Vitals, Unliving, Intuition, Invisibility, Pressure Support, Protected Sense, Psi Static, Psychometry, Reawakened, Recovery, Reduced Consumption, Regrowth, Radiation Tolerance.
- 0075: Language Talent, Less Sleep, Lifting ST, Lightning Calculator, Longevity, Luck, Magery, Magic Resistance, Mana Damper, Mana Enhancer, Medium, Metabolism Control, Microscopic Vision, Mimicry, Power Investiture, Mind Probe, Mind Reading, Mind Shield, Mindlink, Nictitating Membrane.
- 0076: Night Vision, Oracle, Parabolic Hearing, Payload, Penetrating Vision, Perfect Balance, Peripheral Vision, Plant Empathy, Precognition, Puppet, Racial Memory, Sealed, Super Luck, Telescopic Vision, Temperature Tolerance, Temporal Inertia, Tenure, Terrain Adaptation, Ultrahearing, Ultrasonic Speech.
- 0077: Ultravision, Unaging, Unfazeable, Universal Digestion, Vacuum Support, Versatile, Voice, Walk on Air, Walk on Liquid, Talent, Teeth, True Faith, Trained by a Master, Vibration Sense, Visualization, Subsonic Hearing, Subsonic Speech, Super Climbing, Super Jump, Supernatural Durability.

Поля перенесены из seed с идемпотентной вставкой по entry_type + name_original; NULL integer-поля типизированы явно.

## Покрытие категорий

- Disadvantages: 39 seed entries + дополнительные индексные записи.
- Quirks: 31.
- Negative Wealth: 3.
- Advantages: 120/120 seed entries.

## CI

Commit 0077: `4f331c87cb174552f93bee894b9cab7cbf10af84`. CI для последнего head должен быть проверен отдельно; предыдущие push workflow 0075/0076 выполнялись, но их результаты не следует переносить на 0077.

PR #11 остаётся Draft, base `ge-027-10-trait-prerequisites`. Live Supabase не менялась.
