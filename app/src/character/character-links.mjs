export function getCharacterReferenceLabels(data, section, id) {
  if (section === "skills" && data.combat.quick_access.skills.includes(id)) {
    const skill = data.skills.find(item => item.id === id);
    return skill ? [`Быстрый доступ · навык «${skill.name}»`] : ["Быстрый доступ · навык"];
  }
  if (section === "equipment" && data.combat.quick_access.weapons.includes(id)) {
    const weapon = data.equipment.find(item => item.id === id);
    return weapon ? [`Быстрый доступ · оружие «${weapon.name}»`] : ["Быстрый доступ · оружие"];
  }
  return [];
}

export function removeCharacterEntryAndReferences(data, section, id) {
  const next = structuredClone(data);
  next[section] = next[section].filter(item => item.id !== id);
  if (section === "skills") next.combat.quick_access.skills = next.combat.quick_access.skills.filter(ref => ref !== id);
  if (section === "equipment") next.combat.quick_access.weapons = next.combat.quick_access.weapons.filter(ref => ref !== id);
  return next;
}
