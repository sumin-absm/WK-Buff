// run with "npx ts-node ./generateGameData.ts"

import fs from 'node:fs';
import path from 'node:path';

import {getBuffWhitelist} from '../../src/main/games/sr/buffWhitelist';

import buffNames from './buff_names.json';
import buffNamesEn from './buff_names_en.json';
import buffTable from './gamefiles/BuffTable.json';
import skillOverride from './gamefiles/SkillOverrides.en.json';
import skillTable from './gamefiles/SkillTable.json';
import npcs from './npc.json';
import npcsEn from './npcEn.json';
import skillNames from './skill_names.json';
import skillNamesEn from './skill_names_en.json';

function extract(obj, ignoreDefaultName) {
  const id = +obj.Id.toString();
  const nameCn = obj.NameDesign;
  const buffType = obj.BuffType;
  let nameEn = obj.Name;
  let icon = obj.Icon;
  const desc = obj.Desc;
  if (icon) {
    const m = icon.match(/^.*\/(.*)$/);
    if (m && m[1]) {
      icon = m[1];
    }
  }

  if (!nameEn || nameEn == ignoreDefaultName) nameEn = nameCn;

  return {id, nameCn, nameEn, icon, desc, buffType};
}

function processGameFiles() {
  const gameData = JSON.parse(fs.readFileSync(path.join(__dirname, 'srGameDataBase.json'), 'utf8'));

  // skill
  for (const k of Object.keys(skillTable)) {
    const {id, nameCn, nameEn, icon} = extract(skillTable[k], '场地标记01');
    gameData.skill_names[k] = nameCn;
    if (nameEn != nameCn) {
      gameData.translations.en.skill[nameCn] = nameEn;
    }

    // only use icon data from the gamefiles, their names are bad
    if (icon) {
      const iconPath = `assets/sr/origIcons/${icon}.png`;
      if (fs.existsSync(path.join(__dirname, '../..', iconPath))) {
        gameData.Icons[`skill_${id}`] = iconPath;
      }
    }
  }

  for (const k of Object.keys(skillNames.skill_names)) {
    gameData.skill_names[k] = skillNames.skill_names[k];
  }

  for (const k in skillNames.skill_names) {
    const val = skillNamesEn.skill_names[k];

    if (val) {
      gameData.translations.en.skill[skillNames.skill_names[k]] = val;
    }

    if (skillOverride[k]) {
      const name = skillOverride[k].Name;
      if (name) {
        gameData.translations.en.skill[skillNames.skill_names[k]] = name;
      }

      let icon = skillOverride[k].Icon;
      if (icon) {
        const m = icon.match(/^.*\/(.*)$/);
        if (m && m[1]) {
          icon = m[1];
        }
        const iconPath = `assets/sr/origIcons/${icon}.png`;
        if (fs.existsSync(path.join(__dirname, '../..', iconPath))) {
          gameData.Icons[`skill_${k}`] = iconPath;
        }
      }
    }
  }

  // buff
  const isImagineBuff = (id) => {
    return (id > 2110000 && id < 2110999) || (id >= 3200003 && id <= 3200027);
  };
  const isFoodBuff = (id) => {
    return id > 2032001 && id < 2033999;
  };

  for (const k of Object.keys(buffTable)) {
    const {id, nameCn, nameEn, icon, desc} = extract(buffTable[k], '气刃突刺计数');

    // only use imagine and food buffs from buff table
    if (!isImagineBuff(id) && !isFoodBuff(id) && !getBuffWhitelist().includes(id)) continue;

    gameData.buff_names[k] = nameCn;
    if (nameEn != nameCn) {
      gameData.translations.en.buff[nameCn] = nameEn;
      if (isFoodBuff(id) && desc != '气刃突刺计数') {
        // food buff use desc for english name
        gameData.translations.en.buff[nameCn] = `Food Buff: ${desc}`;
      }
    }
  }

  // overrides
  for (const k of Object.keys(buffNames.buff_names)) {
    gameData.buff_names[k] = buffNames.buff_names[k];
  }

  for (const k in buffNamesEn) {
    gameData.translations.en.buff[k] = buffNamesEn[k];
  }

  // npc
  gameData.npc_names = npcs;

  for (const k in npcs) {
    gameData.translations.en.npc[npcs[k]] = npcsEn[k];
  }


  fs.writeFileSync(
      path.join(__dirname, '../../src/main/games/sr/srGameData.json'),
      JSON.stringify(gameData, null, 2));
}

function main() {
  processGameFiles();
}
main();
