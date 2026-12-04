import {createHash} from 'crypto';
import {app, BrowserWindow} from 'electron';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Readable} from 'node:stream';

import {bossIcon} from '../renderer/svgIcons';

import {BossOnlyCalc, IsDamageEventByMe, NewDamageEntryFromEvent, NewEncounterStatEntry, NewPlayerStatFromDamageEntry, TargetType} from './datastructs';
import {DefaultMeterConfig} from './defaultMeterConfig';
import {GameInterface} from './games/sr/sr';
import {getAppInstalledPath, isWindowValid, openBreakdown, openCooldownWin, waitForWindowReady} from './main';
import {streamJson} from './streamJson';

const GAME_EVENT_ENDPOINT = 'http://127.0.0.1:8703';
const meterDataDir = 'meterLogs';
const tmpSaveDataPath = path.join(meterDataDir, '.autosaveData.gz');
if (!fs.existsSync(meterDataDir)) {
  fs.mkdirSync(meterDataDir);
}

let nextSequence: number = 0;
let browserWindow: BrowserWindow;
let cooldownWin: BrowserWindow;
let allEventData: GameEvent[] = [];
let allEventDataAutoSave;
let meterConfig: MeterConfig = {};
let debugFirstTimestamp: number = 0;
let startupOptions = {};
let eventReadable;

const defaultMeterConfigPath = path.join(getAppInstalledPath(), 'meterConfig.json');
const meterState = {
  'bDebugEnabled' : false,
  'bViewOnlyMode' : false,
  'viewOnlyModeTitle' : '',
  'meterConfigPath' : defaultMeterConfigPath,

  'bDummyMode' : false,
  'persistentBuffs' : {},
};
const dummyModeDuration: number = 181000;

async function getGameEvent(seq: number) {
  try {
    const response = await fetch(
        GAME_EVENT_ENDPOINT + `/api/v1?seq=${seq}`, {signal : AbortSignal.timeout(1000)});
    if (response.status == 200) {
      return response.json();
    }
    throw new Error('fetch gameEvent failed');
  } catch (err) {
    nextSequence = 0;
    if (err.name === 'TimeoutError') {
      // console.log('fetch timeout');
      return;
    }
    throw new Error('fetch gameEvent failed');
  }
}

/* old code not used anymore, now using streamJson
function downloadDataInternal(filepath: string) {
  let data = allEventData;
  if (GameInterface && GameInterface.getSignature) {
    data = {
      'signature' : GameInterface.getSignature(),
      'data' : allEventData,
      'version' : meterState.version,
      'timestamp' : Date.now(),
    };
  }
  const stream = new Response(JSON.stringify(data)).body.pipeThrough(new CompressionStream('gzip'));
  new Response(stream).blob().then((blob) => {
    blob.arrayBuffer().then((buffer) => {
      fs.writeFileSync(filepath, Buffer.from(buffer));
      console.log(`saved data to ${filepath}`);
    });
  });
}
*/

async function downloadData() {
  const d = new Date();
  let datestring = '';
  datestring += ('0' + (d.getMonth() + 1)).slice(-2) + '-';
  datestring += ('0' + d.getDate()).slice(-2) + '-';
  datestring += d.getFullYear() + '_';
  datestring += ('0' + d.getHours()).slice(-2);
  datestring += ('0' + d.getMinutes()).slice(-2);
  datestring += ('0' + d.getSeconds()).slice(-2);

  const filepath = path.join(meterDataDir, `meterdata-${datestring}.gz`);

  await setupAutoSaveFile(filepath);
  openDirectory(path.dirname(filepath));
}

function openDirectory(dir: string) {
  let explorer;
  switch (os.platform()) {
    case 'win32':
      explorer = 'explorer';
      break;
    case 'linux':
      explorer = 'xdg-open';
      break;
    case 'darwin':
      explorer = 'open';
      break;
  }
  spawn(explorer, [ dir ], {detached : true}).unref();
}



// meter config
const ENCOUNTER_MIN_DURATION_MS = 5 * 1000;
const ENCOUNTER_MIN_DAMAGE = 1000000;

const showBreakdownForMe = false;
const showAttackId = false;

let encounterStats: {[key: number]: EncounterStat} = {};
const INVALID_ENCOUNTER = 0xffffffff;
let renderedEncounter = INVALID_ENCOUNTER;
let currentEncounter = 0;
let lastCombatTimestamp = 0;

function formatDamageNumber(dmg: bigint) {
  const n = Number(dmg);

  if (meterConfig.formatDamageNumberDisable) {
    return n.toString();
  }

  if (n < 1000) return n.toString();
  if (n < 1000000) return `${(n / 1000).toFixed(2)}K`;
  if (n < 1000000000) return `${(n / 1000000).toFixed(2)}M`;
  if (n < 1000000000000) return `${(n / 1000000000).toFixed(2)}B`;
}

function msToStringFormat(ms: number) {
  // let hh = Math.floor(ms / 1000 / 3600);
  const mm = Math.floor(ms / 1000 / 60) % 60;
  const ss = Math.floor(ms / 1000) % 60;
  // let milli = ms % 1000;

  return `${mm.toString().padStart(2, '0')}:${ss.toString().padStart(2, '0')}`;
}

function getGameData() {
  return GameInterface.getGameData ? GameInterface.getGameData() : {};
}

function shouldEventUpdateDuration(event: any, encounterId: number) {
  if (event.EventType == 'Damage') {
    // dummy mode should not update duration by dmg event from others if encounter has not started
    if (meterState.bDummyMode && !IsDamageEventByMe(event) &&
        encounterStats[currentEncounter].StartTime == 0) {
      return false;
    }
    // update duration as long as there's damage, from either enemy or player
    if (event.Data.Damage > 0) {
      return true;
    }
  }
  return false;
}

function shouldIgnoreDamageEvent(event: any, encounterId: number) {
  if (event.EventType == 'Damage') {
    const damageEvent = event.Data;
    if (damageEvent.Damage == 0 && !damageEvent.bEvade) return true;

    // TODO: skip enemies' attacks for now
    if (damageEvent.bIsEnemy) return true;

    // skip damage done to player
    if (damageEvent.TargetType == TargetType.Player) return true;

    // if (encounterStats[currentEncounter].EnemyList.includes(damageEvent.entityId)) return true;

    // in dummy mode ignore damage that are not from me
    // and ignore damage that hit other targets
    if (meterState.bDummyMode && meterConfig.debugDummyModeNonSingleTarget != true) {
      if (!IsDamageEventByMe(event)) return true;

      let targetEnemy = undefined;
      try {
        targetEnemy = encounterStats[encounterId].EnemyList[0];
      } catch {
      }

      if (targetEnemy) {
        const entry = NewDamageEntryFromEvent(event, 0);
        if (entry.targetEntityId != targetEnemy) return true;
      }
    }
  }

  return false;
}

function isBossOnlyEncounter(encounterId: number) {
  return encounterId % 2 == 1;
}

function getBossOnlyEncounterId(encounterId: number) {
  return Math.floor(encounterId / 2) * 2 + 1;
}

function getNonBossOnlyEncounterId(encounterId: number) {
  return Math.floor(encounterId / 2) * 2;
}

function getNextEncounterId(encounterId: number) {
  return (Math.floor(encounterId / 2) + 1) * 2;
}

function nextEncounter() {
  currentEncounter = getNextEncounterId(currentEncounter);
}

function isBoss(stat: EncounterStat, entityId: string) {
  if (stat && stat.EnemyList && entityId && stat.EnemyList.includes(entityId)) {
    let topDamageReceived = 0n;
    for (const e of stat.EnemyList) {
      if (topDamageReceived < stat.Data[e].damageReceived) {
        topDamageReceived = stat.Data[e].damageReceived;
      }
    }

    // enemy that has 70% damage of the most damaged entity are considered boss
    if (stat.Data[entityId].damageReceived > topDamageReceived * 7n / 10n) {
      return true;
    }
  }
  return false;
}

function recalculateBossOnly(encounterId: number) {
  const bossOnlyEncounterId = getBossOnlyEncounterId(encounterId);
  if (encounterId == bossOnlyEncounterId) {
    return;
  }

  const stat = encounterStats[encounterId];

  if (!stat.StartTime || !stat.EndTime) {
    return;
  }

  encounterStats[encounterId].BossCalc = BossOnlyCalc.InProgress;
  const bosses = [];
  for (const e of stat.EnemyList) {
    if (isBoss(stat, e)) {
      bosses.push(e);
    }
  }

  if (!bosses.length) {
    encounterStats[encounterId].BossCalc = BossOnlyCalc.CalcFinishedWithoutBoss;
    return;
  }
  encounterStats[encounterId].BossCalc = BossOnlyCalc.CalcFinishedWithBoss;

  const newEvents = [];
  let firstDamageIndex = undefined;
  let lastDamageIndex = undefined;
  let firstDamageTime = 0;
  let lastDamageTime = 0;
  for (const i in allEventData) {
    const ts = +allEventData[i].TimestampMs;
    if (ts < stat.StartTime) {
      continue;
    }
    if (ts > stat.EndTime) {
      continue;
    }

    const e = GameInterface.dataPreprocess([ allEventData[i] ]);
    if (!e || !e[0]) {
      continue;
    }

    for (const gameEvent of e) {
      if (shouldIgnoreDamageEvent(gameEvent, bossOnlyEncounterId)) {
        continue;
      }
      if (gameEvent.EventType == 'Damage') {
        const entry = NewDamageEntryFromEvent(gameEvent, bossOnlyEncounterId);
        const target = entry.targetEntityId;
        if (!bosses.includes(target)) {
          continue;
        }
        lastDamageTime = ts;
        lastDamageIndex = i;
        if (!firstDamageTime) {
          firstDamageIndex = i;
          firstDamageTime = ts;
        }
      }

      newEvents.push(gameEvent);
    }
  }

  const oldCurrentEncounter = currentEncounter;
  currentEncounter = bossOnlyEncounterId;

  encounterStats[bossOnlyEncounterId] = NewEncounterStatEntry(bossOnlyEncounterId);
  encounterStats[bossOnlyEncounterId].BossCalc = BossOnlyCalc.CalcFinishedWithBoss;

  processEvents(newEvents);

  encounterStats[bossOnlyEncounterId].StartTime = firstDamageTime;
  encounterStats[bossOnlyEncounterId].EndTime = lastDamageTime;
  encounterStats[bossOnlyEncounterId].FinalizeTime = lastDamageTime;

  encounterEnd(lastDamageTime);

  currentEncounter = oldCurrentEncounter;

  cleanupAllEventData(lastDamageIndex);
}

function cleanupAllEventData(index) {
  if (index > 0 && index < allEventData.length) {
    allEventData = allEventData.slice(index + 1);
  }
}

function persistentBuffsCleanup(ts) {
  for (const player in meterState.persistentBuffs) {
    const playerBuffs = meterState.persistentBuffs[player];
    for (const i in playerBuffs) {
      if (ts > playerBuffs[i].endTime) {
        delete playerBuffs[i];
      }
    }
  }
}

function encounterStart(ts: number) {
  let startBuffSnapshot;
  if (!isBossOnlyEncounter(currentEncounter)) {
    // save snapshot
    persistentBuffsCleanup(ts);
    const snapshot = JSON.parse(JSON.stringify(meterState.persistentBuffs));
    Object.freeze(snapshot);
    encounterStats[currentEncounter].startBuffSnapshot = snapshot;
    startBuffSnapshot = encounterStats[currentEncounter].startBuffSnapshot;
  } else {
    // use snapshot from nonboss only encounter
    const id = getNonBossOnlyEncounterId(currentEncounter);
    startBuffSnapshot = encounterStats[id].startBuffSnapshot;
  }

  encounterStats[currentEncounter].StartTime = ts;
  for (const player in startBuffSnapshot) {
    if (encounterStats[currentEncounter].Data[player] == undefined) {
      encounterStats[currentEncounter].Data[player] = {};
    }
    encounterStats[currentEncounter].Data[player].buffData =
        JSON.parse(JSON.stringify(startBuffSnapshot[player]));
  }

  // clamp buffs
  for (const player in encounterStats[currentEncounter].Data) {
    const currentBuffs = encounterStats[currentEncounter].Data[player].buffData;
    if (!currentBuffs) continue;

    for (const b in currentBuffs) {
      const buff = currentBuffs[b];
      buff.accumulationTime = 0;
      if (buff.endTime < ts) {
        delete currentBuffs[b];
      } else if (buff.startTime) {
        buff.startTime = ts;
      }
    }
  }
}

function updateBuffs(ts: number, bForceEnd: boolean = false) {
  if (encounterStats[currentEncounter].bIsEncounterFinalized) {
    return;
  }

  ts = ts <= lastCombatTimestamp ? ts : lastCombatTimestamp;
  for (const i in encounterStats[currentEncounter].Data) {
    const data = encounterStats[currentEncounter].Data[i];
    if (data && data.buffData) {
      const currentBuffs = data.buffData
      for (const j in currentBuffs) {
        const buff = currentBuffs[j];
        if (buff.startTime) {
          if (bForceEnd && (buff.endTime == 0 || buff.endTime > ts)) {
            buff.endTime = ts;
          }

          if (buff.startTime > buff.endTime) {
            continue;
            // console.log(`buff startTime is after endTime!!`);
            // console.log(`id: ${j}, ts: ${ts}, st: ${buff.startTime}, dt: ${ts -
            // buff.startTime}`);
          }

          if (buff.endTime && ts >= buff.endTime) {
            const timeToAdd = buff.endTime - buff.startTime;
            buff.accumulationTime += timeToAdd > 0 ? timeToAdd : 0;
            buff.prevEndTime = buff.endTime;
            buff.startTime = 0;
            buff.endTime = 0;
            currentBuffs[j] = buff;
          }
        }
      }
      encounterStats[currentEncounter].Data[i].buffData = currentBuffs;
    }
  }
}

function encounterEnd(ts: number) {
  if (!encounterStats[currentEncounter]) return;
  if (encounterStats[currentEncounter].bIsEncounterFinalized) return;
  if (encounterStats[currentEncounter].StartTime == 0) return;

  updateBuffs(ts, true);

  // don't modify encounterStats[currentEncounter] anymore once bIsEncounterFinalized is set to
  // true
  encounterStats[currentEncounter].bIsEncounterFinalized = true;

  if (encounterStats[currentEncounter].BossCalc == BossOnlyCalc.NotCalculated) {
    recalculateBossOnly(currentEncounter);
  }
}

function tryEndCurrentEncounter(ts: number) {
  const bIsFinalized = isEncounterFinalized(currentEncounter, ts);
  if (bIsFinalized) {
    encounterEnd(ts);
  }
}

function isCombatEndedEvent(event: GameEvent) {
  if (event.EventType == 'CombatStatusChange') {
    if (event.Data && event.Data.New == false) {
      return true;
    }
  }
  return false;
}

function dummyModeTryAutoEnd(ts: number) {
  if (meterState.bDummyMode && meterConfig.dummyModeAutoEndDurationMs) {
    const currentStat = encounterStats[currentEncounter];
    if (currentStat && currentStat.StartTime > 0 &&
        ts >= currentStat.StartTime + meterConfig.dummyModeAutoEndDurationMs) {
      meterEndCurrentEncounter(currentStat.StartTime + meterConfig.dummyModeAutoEndDurationMs);
      return true;
    }
  }
  return false;
}

function processEvents(events: GameEvent[]) {
  for (let i = 0; i < events.length; i++) {
    const gameEvent = events[i];
    const ts = +gameEvent.TimestampMs;

    dummyModeTryAutoEnd(ts);

    if (isCombatEndedEvent(gameEvent)) {
      meterEndCurrentEncounter(ts);
      continue;
    }

    if (gameEvent.EventType == 'MeterEvent') {
      processMeterEvent(gameEvent);
      continue;
    }

    if (debugFirstTimestamp == 0) {
      debugFirstTimestamp = ts;
    }

    let bIsFinalized = isEncounterFinalized(currentEncounter, ts);
    bIsFinalized &= !isBossOnlyEncounter(currentEncounter);

    if (bIsFinalized) {
      if (encounterStats[currentEncounter]) {
        encounterEnd(ts);
        nextEncounter();
      }
    }

    if (!encounterStats[currentEncounter]) {
      encounterStats[currentEncounter] = NewEncounterStatEntry();
    }

    let bNeedUpdateDuration = false;
    if (gameEvent.EventType == 'Damage') {
      bNeedUpdateDuration = processDamageEvent(gameEvent);
      if (bNeedUpdateDuration && encounterStats[currentEncounter].StartTime == 0) {
        // only start when there's damage
        encounterStart(ts);
      }
    } else if (gameEvent.EventType == 'BuffAdd') {
      processBuffAddEvent(gameEvent);
      // } else if (gameEvent.EventType == 'BuffUpdate') {
      //   processBuffUpdateEvent(gameEvent);
    } else if (gameEvent.EventType == 'Dead') {
      processDeadEvent(gameEvent);
      bNeedUpdateDuration = true;
    } else if (gameEvent.EventType == 'CastSkill') {
      processCastSkillEvent(gameEvent);
    }

    if (bNeedUpdateDuration) {
      lastCombatTimestamp = ts;
      updateDuration(ts);
      updateBuffs(ts);
    }
  }
}

function getSkillNameFromSkillId(skillId: string) {
  // this will be used as a key to get localized text
  return `skill_${skillId}`;
}

function processBuffAddEvent(event: any) {
  let ts = +event.TimestampMs;
  const entry = event.Data;
  const player = entry.CharacterId;

  if (!(player in meterState.persistentBuffs)) {
    meterState.persistentBuffs[player] = {}
  }

  if (!(player in encounterStats[currentEncounter].Data)) {
    encounterStats[currentEncounter].Data[player] = {}
  }
  if (!encounterStats[currentEncounter].Data[player]['buffData']) {
    encounterStats[currentEncounter].Data[player]['buffData'] = {};
  }

  const currentBuffs = encounterStats[currentEncounter].Data[player].buffData
  const buffKey = `${entry.BuffId}+${entry.Stack}`;
  const duration = entry.Duration;
  const debounceMs = entry.DebounceMs != undefined ? entry.DebounceMs : 0;

  let buff = currentBuffs[buffKey];
  if (!buff) {
    buff = {
      'key' : buffKey,
      'name' : entry.BuffName,
      'buffId' : entry.BuffId,
      'stack' : entry.Stack,
      'accumulationTime' : 0,
      'startTime' : 0,
      'endTime' : 0,
      'prevEndTime' : 0,
      'debounceExpireTime' : 0,
    };
  }

  // disable debounce check, buff can refresh itself and will have proper timestamp (startTime can
  // be in the past)
  // if (ts < buff.debounceExpireTime) {
  //   return;
  // }

  // save a copy into persistentBuffs
  // and always update the time in persistentBuffs
  meterState.persistentBuffs[player][buffKey] = JSON.parse(JSON.stringify(buff));
  meterState.persistentBuffs[player][buffKey].startTime = ts;
  meterState.persistentBuffs[player][buffKey].endTime = ts + duration;

  // only update in currentEncounter if it's still ongoing
  // otherwise if a buff activates after encounter ends, it will still add to the previous
  // encounter's buff time
  if (encounterStats[currentEncounter].bIsEncounterFinalized) {
    return;
  }

  // set the referrence in currentBuffs
  currentBuffs[buffKey] = buff;

  if (currentBuffs[buffKey].startTime == 0) {
    // clamp startTime from being older than the previous endTime in order to avoid having more
    // than 100% uptime
    const prevEndTime = currentBuffs[buffKey].prevEndTime;
    if (prevEndTime && prevEndTime > ts) {
      ts = prevEndTime;
    }
    currentBuffs[buffKey].startTime = ts;
  }
  currentBuffs[buffKey].endTime = ts + duration;
  currentBuffs[buffKey].debounceExpireTime = currentBuffs[buffKey].startTime + debounceMs;
}

/*
function processBuffUpdateEvent(event: any) {
  const ts = +event.TimestampMs;
  const entry = event.Data;
  const player = entry.CharacterId;

  if (!(player in encounterStats[currentEncounter].Data)) {
    encounterStats[currentEncounter].Data[player] = {}
  }
  if (!encounterStats[currentEncounter].Data[player]['buffData']) {
    encounterStats[currentEncounter].Data[player]['buffData'] = {};
  }

  const currentBuffs = encounterStats[currentEncounter].Data[player].buffData
  const newBuffs = entry.Buffs;

  // add any new buffs
  const gameData = getGameData();
  for (const i in newBuffs) {
    const buffId = Number(newBuffs[i]);
    const buffIdx = `buff_${buffId}`;
    let buff = currentBuffs[buffIdx];
    if (!buff) {
      let buffName = buffIdx;
      if (gameData.BuffId && gameData.BuffId[buffId]) {
        buffName = gameData.BuffId[buffId];
        // buffName = loctext(buffName);
      }
      buff = {
        'name' : buffName,
        'buffId' : buffId,
        'accumulationTime' : 0,
        'startTime' : 0,
        'endTime' : 0,
      };
    }
    if (buff.startTime == 0) {
      buff.startTime = ts;
    }
    currentBuffs[buffIdx] = buff;
  }

  // remove any old buffs
  for (const ob in currentBuffs) {
    const buff = currentBuffs[ob];
    const buffId = +buff.buffId;
    if (!newBuffs.includes(buffId) && buff.startTime != 0) {
      // TODO: buff time calculation might be inaccurate,
      // we could still add time to accumulationTime after the fight ends.
      // need more accurate way to determine when the fight ends
      // (encounter endTime) instead of relying on MapChange
      const timeToAdd = ts - buff.startTime;
      buff.accumulationTime += timeToAdd > 0 ? timeToAdd : 0;
      buff.startTime = 0;
      buff.endTime = 0;
    }
    currentBuffs[ob] = buff;
  }

  encounterStats[currentEncounter].Data[player].buffData = currentBuffs;
}
*/

function processCastSkillEvent(event: any) {
  const entry = event.Data;
  const player = entry.CharacterId;
  if (!player) {
    return;
  }

  if (!(player in encounterStats[currentEncounter].Data)) {
    encounterStats[currentEncounter].Data[player] = {}
  }
  if (!encounterStats[currentEncounter].Data[player]['castSkillData']) {
    encounterStats[currentEncounter].Data[player]['castSkillData'] = {};
  }
  const currentCastSkill = encounterStats[currentEncounter].Data[player].castSkillData;
  if (!currentCastSkill[entry.SkillID]) {
    currentCastSkill[entry.SkillID] = {
      'count' : 0,
      'name' : '',
    };
  }
  currentCastSkill[entry.SkillID].count++;
  currentCastSkill[entry.SkillID].name = getSkillNameFromSkillId(entry.SkillID);

  encounterStats[currentEncounter].Data[player].castSkillData = currentCastSkill;
}

function processDeadEvent(event: any) {
  const player = event.Data.CharacterId;
  if (!player) {
    return;
  }
  if (!(player in encounterStats[currentEncounter].Data)) {
    encounterStats[currentEncounter].Data[player] = {}
  }
  if (!encounterStats[currentEncounter].Data[player]['deadData']) {
    encounterStats[currentEncounter].Data[player]['deadData'] = {
      'count' : 0,
    };
  }
  encounterStats[currentEncounter].Data[player]['deadData'].count++;
}

function processDamageEvent(event: any) {
  const dmg = event.Data;
  const bUpdateDuration = shouldEventUpdateDuration(event, currentEncounter);
  if (shouldIgnoreDamageEvent(event, currentEncounter)) {
    return bUpdateDuration;
  }

  const entry = NewDamageEntryFromEvent(event, currentEncounter);

  const player = entry.entityId;
  const target = entry.targetEntityId;
  if (!(player in encounterStats[currentEncounter].Data)) {
    encounterStats[currentEncounter].Data[player] = {};
  }
  if (!(target in encounterStats[currentEncounter].Data)) {
    encounterStats[currentEncounter].Data[target] = {};
  }

  if (!encounterStats[currentEncounter].Data[player]['damageEvents']) {
    encounterStats[currentEncounter].Data[player]['damageEvents'] = [];
  }
  encounterStats[currentEncounter].Data[player].damageEvents.push(entry);

  if (!encounterStats[currentEncounter].Data[player]['damageData']) {
    encounterStats[currentEncounter].Data[player]['damageData'] =
        NewPlayerStatFromDamageEntry(entry);
  }

  const bShouldNotAddEnemy = meterState.bDummyMode &&
      meterConfig.debugDummyModeNonSingleTarget != true &&
      encounterStats[currentEncounter].EnemyList.length > 0;

  // mark target as enemy if it's hit by player
  if (entry.isPlayer && !encounterStats[currentEncounter].EnemyList.includes(target) &&
      !bShouldNotAddEnemy) {
    // console.log(`add ${entry.targetEntityId} to enemy list`);
    encounterStats[currentEncounter].EnemyList.push(target);
  }

  if (meterState.bDummyMode && meterConfig.debugDummyModeNonSingleTarget != true &&
      !encounterStats[currentEncounter].EnemyList.includes(target)) {
    return false;
  }

  if (!encounterStats[currentEncounter].Data[target].damageReceived) {
    encounterStats[currentEncounter].Data[target].damageReceived = 0n;
  }
  encounterStats[currentEncounter].Data[target].damageReceived += entry.damage;

  // update damage stat
  const damageData = encounterStats[currentEncounter].Data[player].damageData;
  damageData.damage += entry.damage;
  damageData.heal += entry.heal;
  damageData.shiled += entry.shield;
  damageData.hitCount += entry.damage != 0n ? 1 : 0;

  // update display name related properties
  if (entry.classId && GameInterface.updateClassId) {
    const c = GameInterface.updateClassId(damageData.classId, event);
    damageData.classId = c.classId;
    damageData.className = c.className;
  }
  if (entry.gearScore) {
    damageData.gearScore = entry.gearScore;
  }
  if (entry.sr) {
    damageData.sr = JSON.parse(JSON.stringify(entry.sr));
  }
  damageData.visibleName = entry.visibleName;

  for (const [key, value] of Object.entries(entry.flags)) {
    damageData.hitWithFlag[key].count += value ? 1 : 0;
  }
  encounterStats[currentEncounter].Data[player].damageData = damageData;

  encounterStats[currentEncounter].TotalDamageDealt += entry.damage;

  return bUpdateDuration;
}

function updateDuration(inNow: number = Date.now()) {
  const now = +inNow;
  const ts = lastCombatTimestamp;
  if (encounterStats[currentEncounter] && encounterStats[currentEncounter].StartTime) {
    encounterStats[currentEncounter].EndTime = ts;
    encounterStats[currentEncounter].Duration =
        encounterStats[currentEncounter].EndTime - encounterStats[currentEncounter].StartTime;

    encounterStats[currentEncounter].TotalDps = encounterStats[currentEncounter].Duration == 0 ?
        0n :
        encounterStats[currentEncounter].TotalDamageDealt * 1000n /
            BigInt(encounterStats[currentEncounter].Duration);

    if (meterConfig.endCombatTimeout > 0) {
      encounterStats[currentEncounter].FinalizeTime = now + meterConfig.endCombatTimeout;
    }
  }
}

function filterEncounter(encounter: EncounterStat) {
  if (!encounter) return true;

  if (encounter.Duration < ENCOUNTER_MIN_DURATION_MS ||
      encounter.TotalDamageDealt < ENCOUNTER_MIN_DAMAGE) {
    return true;
  }
  return false;
}

function getPlayerName(dmgData) {
  const playerName = dmgData.visibleName;

  const bHideNames = meterConfig.hideNames;
  const bIsMe = dmgData.isMe;

  let newName = '';
  let className = '';
  let srSeasonLevelText = '';
  let srSeasonStrengthText = '';
  if (dmgData.className) {
    className = dmgData.className;
    try {
      const translated = meterState.translationTable.class[className];
      className = translated ? translated : className;
    } catch {
    }
  }
  if (dmgData.sr) {
    if (meterConfig.srShowSeasonLevel) {
      srSeasonLevelText = dmgData.sr.SeasonLevel ? `-${dmgData.sr.SeasonLevel}` : '';
    }
    if (meterConfig.srShowSeasonStrength) {
      srSeasonStrengthText = dmgData.sr.SeasonStrength ? `-${dmgData.sr.SeasonStrength}` : '';
    }
  }
  if (className != '' || srSeasonLevelText != '') {
    newName = `[${className}${srSeasonLevelText}]`;
  }
  newName += ` ${(!bHideNames || bIsMe) ? playerName : 'Player'}`;
  if (dmgData.gearScore || srSeasonLevelText != '') {
    newName += ` (${dmgData.gearScore}${srSeasonStrengthText})`;
  }

  return newName;
}

function getEnemyDisplayName(enemy: string) {
  let enemyDisplayName = enemy;
  try {
    const translated = meterState.translationTable.npc[enemy];
    enemyDisplayName = translated ? translated : enemy;
  } catch {
  }
  return enemyDisplayName;
}

function generateDpsEntry(
    encounterId: number, entityId: string, withBreakdown = false, showEntityId = false) {
  const currentStat = encounterStats[encounterId];
  const isEnemy = currentStat.EnemyList && currentStat.EnemyList.includes(entityId);

  let totalDamage = 0n;
  let topDamage = 0n;
  for (const i in currentStat.Data) {
    if (currentStat.EnemyList.includes(i)) {
      continue;
    }
    if (!currentStat.Data[i].damageData) {
      continue;
    }
    if (currentStat.Data[i].damageData.damage > topDamage) {
      topDamage = currentStat.Data[i].damageData.damage;
    }
    totalDamage += currentStat.Data[i].damageData.damage;
  }

  let playerName = entityId;
  let isMeDiv = `<div class="playerName">`;
  let dmgPercent = 0;
  let dps = 0;
  let dmgPercentWidth = `2px`;
  let skillBreakdownDiv = '';
  let dmgData = undefined;

  if (!isEnemy) {
    dmgData = encounterStats[encounterId].Data[entityId].damageData;

    dmgPercent = Number(1000n * dmgData.damage / totalDamage);
    dmgPercent = (dmgPercent / 10).toFixed(1);
    const topDmgPercent = Number(100n * dmgData.damage / topDamage);
    dps = currentStat.Duration == 0 ? 0n : dmgData.damage * 1000n / BigInt(currentStat.Duration);
    dmgPercentWidth = dmgPercent != 0 ? `${topDmgPercent}%` : `2px`;
    if (dmgData.isMe) {
      isMeDiv = `<div class="isMeText">`;
    }
    if (dmgData.entityId == 'unknown_id' || dmgData.entityId == 'ElementalBurst') {
      isMeDiv = `<div>`;
    }
    playerName = getPlayerName(dmgData);
    if (showEntityId) {
      playerName += `_${dmgData.entityId}`;
    }


    skillBreakdownDiv = renderSkillBreakdown(encounterStats, encounterId, entityId);
    if (skillBreakdownDiv != '') {
      skillBreakdownDiv = `<div class="tableSeparator"></div><div class="skillBreakdown">${
          skillBreakdownDiv}</div>`;
    }
  }

  let buffBreakdownDiv = renderBuffBreakdown(encounterStats, encounterId, entityId);
  if (buffBreakdownDiv != '') {
    buffBreakdownDiv =
        `<div class="tableSeparator"></div><div class="buffBreakdown">${buffBreakdownDiv}</div>`;
  }

  let deathCount = 0;
  if (encounterStats[encounterId].Data[entityId].deadData) {
    deathCount = encounterStats[encounterId].Data[entityId].deadData.count;
  }

  const gameData = getGameData();
  const classIcon =
      (gameData.Icons && dmgData && dmgData.classId) ? gameData.Icons[dmgData.classId] : false;
  let classIconDiv = '';
  if (classIcon) {
    classIconDiv = `<img class="rowClassIconImg" src="../../${classIcon}" />`;
  }

  const id = `${encounterId}_##_${entityId}`;
  let allContent = '';

  if (isEnemy) {
    allContent += `
    <tr id="${id}" class="hoverHighlight">
      <td class="tdClassIcon"></td>
      <td class="tdName">${isMeDiv}${playerName}</div></td>
    </tr>`;
  } else {
    let color = '#f0f0f0';
    if (gameData.BarColorByClass && gameData.BarColorByClass[dmgData.classId]) {
      color = gameData.BarColorByClass[dmgData.classId];
    }
    allContent += `
    <tr id="${id}" class="hoverHighlight dpsEntry" style="--width-percent: ${
        dmgPercentWidth};--color: ${color};">
      <td class="tdClassIcon">${classIconDiv}</td>
      <td class="tdName">${isMeDiv}${playerName}</div></td>
      <td>${dmgPercent}%</td>
      <td>${deathCount}</td>
      <td>${formatDamageNumber(dmgData.damage)}</td>
      <td class="tdBold">${formatDamageNumber(dps)}</td>
      <td>${Math.floor(dmgData.hitWithFlag.bCriticalHit.count / dmgData.hitCount * 100)}%</td>
    <!--
    </tr>
    <tr>
      <td colspan=7>
        <div class="rowBar" style="width: ${dmgPercentWidth};"></div>
      </td>
    -->
    </tr>`;
  }
  allContent += `
    <tr>
      <td colspan=7>
        <div class="breakdownWrapper">
          ${withBreakdown ? skillBreakdownDiv : ''}
          ${withBreakdown ? buffBreakdownDiv : ''}
        </div>
      </td>
    </tr>`;
  return allContent;
};

function generateEnemyEntry(encounterId: number) {
  let allContent = '';
  const currentStat = encounterStats[encounterId];

  const sortedKeys = [];
  let totalDamageReceived = 0n;
  for (const i of currentStat.EnemyList) {
    totalDamageReceived += currentStat.Data[i].damageReceived;
    sortedKeys.push(i);
  }
  sortedKeys.sort((a, b) => {
    const aval = currentStat.Data[a].damageReceived;
    const bval = currentStat.Data[b].damageReceived;
    return Number(bval - aval);
  });

  for (const i in sortedKeys) {
    if (+i >= meterConfig.maxNumOfDisplayEnemy) {
      break;
    }
    const enemy = sortedKeys[i];
    const entityId = enemy;
    const id = `${encounterId}_##_${entityId}`;
    const bossIconContent = isBoss(currentStat, enemy) ? bossIcon : '';

    const numOfColumns = 3;
    const percent =
        Math.round(Number(100n * currentStat.Data[enemy].damageReceived / totalDamageReceived));
    const percentWidth = percent ? `${percent}%` : `2px`;
    allContent += `
    <tr id="${id}" class="hoverHighlight">
      <td class="tdClassIcon">${bossIconContent}</td>
      <td class="tdName">${getEnemyDisplayName(enemy)}</div></td>
      <td>${formatDamageNumber(currentStat.Data[enemy].damageReceived)}</div></td>
    </tr>
    <tr>
      <td colspan=${numOfColumns}>
        <div class="enemyDmgReceiveBar" style="width: ${percentWidth};"></div>
      </td>
    </tr>`;
  }
  return allContent;
}

export function unixTimeToLocalString(ts: number) {
  const date = new Date(+ts);
  const hours = date.getHours();
  const minutes = '0' + date.getMinutes();
  const seconds = '0' + date.getSeconds();
  const formattedTime = hours + ':' + minutes.substr(-2) + ':' + seconds.substr(-2);
  return formattedTime;
}

function getMostDamageRecievedEnemy(encounterId: number, enemy: string = undefined) {
  const currentStat = encounterStats[encounterId];
  let damageReceived = 0n;

  if (currentStat && currentStat.EnemyList) {
    for (const e of currentStat.EnemyList) {
      if (!(e in currentStat.Data)) continue;

      const d = currentStat.Data[e].damageReceived;
      if (d > damageReceived) {
        damageReceived = d;
        enemy = e;
      }
    }
  }
  return [ enemy, damageReceived ];
}

function getEncounterDisplayName(encounterId: number) {
  const currentStat = encounterStats[encounterId];

  const [enemy, damageReceived] = getMostDamageRecievedEnemy(encounterId, 'no encounter');
  let timestampString = '--:--:--';
  const bossIconContent = isBoss(currentStat, enemy) ? bossIcon : '';

  if (currentStat && currentStat.EnemyList) {
    if (currentStat.StartTime != 0) {
      timestampString = unixTimeToLocalString(currentStat.StartTime);
    }
  }

  const showEncounterId = meterState.bDebugEnabled ? `{${encounterId}} ` : '';
  return `[${timestampString}] ${showEncounterId}${bossIconContent} ${getEnemyDisplayName(enemy)}`;
}

function renderMeter(encounterId: number, forceUnpause: boolean = false) {
  if (!browserWindow) {
    return;
  }

  if (!(encounterId in encounterStats)) {
    return;
  }

  // don't render during playback
  if (meterState.bIsPlayback) {
    return;
  }

  // backtrace debug
  // console.trace(`renderMeter ${encounterId}`);

  // skip renderMeter if there's no damage
  // unless it's the first encounter, so that it doesn't get stuck on the loading UI
  if (!forceUnpause && encounterId != 0 && encounterStats[encounterId].TotalDamageDealt == 0n) {
    return;
  }

  let encounterList = '';
  let hasCurrentEncounter = false;
  for (const k in encounterStats) {
    const i = +k;
    if (i != currentEncounter && filterEncounter(encounterStats[i])) continue;
    if (isBossOnlyEncounter(i)) continue;

    hasCurrentEncounter |= i == currentEncounter;
    const isCurrentClass = i == currentEncounter ? 'currentEncounter' : 'oldEncounter';
    const isFinalizedClass = isEncounterFinalized(i) ? ' finalizedEncounter' : '';
    const isSelectedClass =
        (i == encounterId || getBossOnlyEncounterId(i) == encounterId) ? ' selectedEncounter' : '';
    const encounterEntry = `
        <tr class="${isCurrentClass}${isFinalizedClass}${isSelectedClass}" id="${i}">
          <th class="tdName" colspan=1>${getEncounterDisplayName(i)}</th>
          <th>${formatDamageNumber(encounterStats[i].TotalDamageDealt)}</th>
          <th>${formatDamageNumber(encounterStats[i].TotalDps)}</th>
          <th>${msToStringFormat(encounterStats[i].Duration)}</th>
        </tr>`;
    encounterList = `${encounterEntry}${encounterList}`;
  }
  if (!hasCurrentEncounter && currentEncounter != INVALID_ENCOUNTER &&
      encounterStats[currentEncounter]) {
    const encounterEntry = `
        <tr class ="currentEncounter" id="${currentEncounter}">
          <th class="tdName" colspan=1>${getEncounterDisplayName(currentEncounter)}</th>
          <th>${formatDamageNumber(encounterStats[currentEncounter].TotalDamageDealt)}</th>
          <th>${formatDamageNumber(encounterStats[currentEncounter].TotalDps)}</th>
          <th>${msToStringFormat(encounterStats[currentEncounter].Duration)}</th>
        </tr>`;
    encounterList = `${encounterEntry}${encounterList}`;
  }
  encounterList = `
      <table class="encounterTable">
        <thead>
          <tr>
            <th class="tdName">Encounter</th>
            <th>Damage</th>
            <th>Party DPS</th>
            <th>Duration</th>
          </tr>
        </thead>
        <tbody>
        ${encounterList}
        </tbody>
      </table>`;

  const currentStat = encounterStats[encounterId];
  let totalDamage = 0n;
  const sortedKeys = [];
  if (!currentStat) {
    console.log(`currentStat not found`);
    return;
  }

  for (const i in currentStat.Data) {
    if (currentStat.EnemyList.includes(i)) {
      continue;
    }
    if (!currentStat.Data[i].damageData) {
      continue;
    }
    totalDamage += currentStat.Data[i].damageData.damage;
    sortedKeys.push(i);
  }
  sortedKeys.sort((a, b) => {
    let aval = currentStat.Data[a].damageData.damage;
    let bval = currentStat.Data[b].damageData.damage;

    if (meterState.bDebugEnabled && meterConfig.showSelfFirst) {
      // self always on top
      if (currentStat.Data[b].damageData.isMe) bval = aval + 1n;
      if (currentStat.Data[a].damageData.isMe) aval = bval + 1n;
    }

    return Number(bval - aval);
  });

  const isCurrentClass = encounterId == currentEncounter ? 'currentEncounter' : 'oldEncounter';
  const isFinalizedClass = isEncounterFinalized(encounterId) ? ' finalizedEncounter' : '';
  const encounterDiv = `
    <div class="entryWrapper">
    <div id="encounterShown">
    <table class="encounterTable">
      <thead>
        <tr class="${isCurrentClass}${isFinalizedClass}">
          <th class="tdName" colspan=1>${getEncounterDisplayName(encounterId)}</th>
          <th>${formatDamageNumber(currentStat.TotalDamageDealt)}</th>
          <th>${formatDamageNumber(currentStat.TotalDps)}</th>
          <th>${msToStringFormat(currentStat.Duration)}</th>
        </tr>
      </thead>
    </table>
    </div>
    <div id="encounterList">
      ${encounterList}
    </div>
    </div>`;

  let dpsTable = '';
  for (let i = 0; i < sortedKeys.length; i++) {
    if (i >= 32) break;
    let dmgData = {
      'entityId' : sortedKeys[i],
      'isMe' : false,
    };
    if (currentStat.Data[sortedKeys[i]].damageData) {
      dmgData = currentStat.Data[sortedKeys[i]].damageData;
    }
    const bShowBreakdown = showBreakdownForMe && dmgData.isMe;

    dpsTable += generateDpsEntry(encounterId, dmgData.entityId, bShowBreakdown);
  }

  let bossOnlyToggleDiv = '';
  if (isBossOnlyEncounter(encounterId)) {
    bossOnlyToggleDiv = `<div class="notShowBossOnly" id="${
        getNonBossOnlyEncounterId(encounterId)}">Boss Only Damage</div>`;
  } else {
    let bHasBoss = false;
    for (const e of currentStat.EnemyList) {
      if (isBoss(currentStat, e)) {
        bHasBoss = true;
        break;
      }
    }
    bossOnlyToggleDiv = bHasBoss ?
        `<div class="showBossOnly" id="${getBossOnlyEncounterId(encounterId)}">All Damage</div>` :
        `<div class="cannotShowBossOnly" id="${encounterId}">No Boss</div>`;
  }
  bossOnlyToggleDiv = isEncounterFinalized(encounterId) ?
      bossOnlyToggleDiv :
      `<div class="cannotShowBossOnly" id="${encounterId}">Ongoing Encounter</div>`;

  const enemyListTable = `
    <table class="dpsTable">
      <thead>
        <tr>
          <th></th>
          <th class="tdName">Enemy</th>
          <th>Damage Received</th>
        </tr>
      </thead>
      <tbody>
      ${generateEnemyEntry(encounterId)}
      </tbody>
    </table>`;

  const meterDivHtml = `
    <div>
    ${encounterDiv}
    ${bossOnlyToggleDiv}
    ${meterConfig.hideEnemyList ? '' : enemyListTable}
    </div>

    <table class="dpsTable">
      <thead>
        <tr>
          <th></th>
          <th class="tdName">Player</th>
          <th>Percent</th>
          <th>Death</th>
          <th>Damage</th>
          <th>DPS</th>
          <th>Crit %</th>
        </tr>
      </thead>
      <tbody class="tripleRow">
      ${dpsTable}
      </tbody>
    </table>
    </div>`;

  const meterUpdateData = {
    meterDivHtml : meterDivHtml,
    encounterId : encounterId,
    forceUnpause : forceUnpause,
  };

  try {
    browserWindow.webContents.send('onAppData', 'meterUpdate', meterUpdateData);
  } catch {
  }
}

function newBreakdownEntryFromDamageEntry(entry: any) {
  const out = {
    'skillName' : entry.skillName,
    'skillId' : entry.skillId,
    'attackId' : entry.attackId,
    'className' : entry.className,
    // 'subBreakdown': {},
    'percent' : 0,
    'hpm' : 0,
    'castSkillCount' : 0,

    'hitCategories' : {}
  };

  for (const [key, ] of Object.entries(entry.flags)) {
    out.hitCategories['default'] = {
      'sum' : 0n,
      'average' : 0n,
      'low' : 0n,
      'high' : 0n,
      'count' : 0,
      'evadeCount' : 0,
      'rate' : 0,
    };
    out.hitCategories[key] = out.hitCategories['default'];
  }
  return out;
}

function renderSkillBreakdown(
    encounterStats: {[key: number]: EncounterStat}, encounterId: number, player: string) {
  const damageEvents = encounterStats[encounterId].Data[player].damageEvents;
  const encStat = encounterStats[encounterId];
  const currentCastSkillCopy = {...encounterStats[encounterId].Data[player].castSkillData};

  const breakdown = {};
  let totalDamage = 0n;
  let className: string;
  for (let i = 0; i < damageEvents.length; i++) {
    const e = damageEvents[i];
    const key = e.skillName;
    // TODO: group up multi-hit skills

    if (!(key in breakdown)) {
      const newEntry = newBreakdownEntryFromDamageEntry(e);
      className = e.className;
      breakdown[key] = {...newEntry};
    }
    totalDamage += e.damage;

    const updateEntryFunc = function(bd: any, e: any) {
      const updateHitCategory = function(key: any, e: any) {
        bd.hitCategories[key].sum += e.damage;
        bd.hitCategories[key].count++;
        if (e.damage > bd.hitCategories[key].high) bd.hitCategories[key].high = e.damage;
        if (bd.hitCategories[key].low == 0 || e.damage < bd.hitCategories[key].low)
          bd.hitCategories[key].low = e.damage;
      };

      if (e.flags.bEvade) {
        bd.hitCategories['default'].evadeCount++;
        return;
      }

      updateHitCategory('default', e);
      for (const [key, value] of Object.entries(e.flags)) {
        if (value) {
          updateHitCategory(key, e);
        }
      }
    };
    updateEntryFunc(breakdown[key], e);
    // updateEntryFunc(breakdown[key].subBreakdown[e[i].skillEffectId],
    // e[i]);
  }

  const updateMinMaxAvgSortFunc = function(bd: any, totalDamage: bigint, duration: number) {
    if (!totalDamage || !duration) {
      return;
    }

    const allCount = bd.hitCategories['default'].count;
    bd.percent = Number(1000n * bd.hitCategories['default'].sum / totalDamage);
    bd.percent = (bd.percent / 10).toFixed(1);
    bd.hitCategories['default'].dps = bd.hitCategories['default'].sum * 1000n / BigInt(duration);
    for (const [key, ] of Object.entries(bd.hitCategories)) {
      const count = bd.hitCategories[key].count;
      if (count > 0) {
        bd.hitCategories[key].average = bd.hitCategories[key].sum / BigInt(count);
        bd.hitCategories[key].rate = Math.round(count / allCount * 100);
      } else {
        bd.hitCategories[key].average = 0;
        bd.hitCategories[key].rate = 0;
      }
    }

    const minutes = duration / 1000 / 60;
    bd.hpm = minutes > 0 ? (allCount / minutes).toFixed(2) : 0;
  };

  const breakdownSortedKeys = [];
  for (const key in breakdown) {
    breakdown[key]['sortedKeys'] = [];
    /*
    for (let kkey in breakdown[key].subBreakdown)
    {
        updateMinMaxAvgSortFunc(breakdown[key].subBreakdown[kkey],
    totalDamage); breakdown[key].sortedKeys.push(kkey);
    }
    breakdown[key].sortedKeys.sort((a, b) => {
        return Number(breakdown[key].subBreakdown[b].damage -
    breakdown[key].subBreakdown[a].damage);
    });
    */

    const skillId = breakdown[key].skillId;
    if (currentCastSkillCopy && currentCastSkillCopy[skillId]) {
      breakdown[key].castSkillCount = currentCastSkillCopy[skillId].count;
      delete currentCastSkillCopy[skillId];
    }

    updateMinMaxAvgSortFunc(breakdown[key], totalDamage, encStat.Duration);
    breakdownSortedKeys.push(key);
  }
  breakdownSortedKeys.sort((a, b) => {
    return Number(
        breakdown[b].hitCategories['default'].sum - breakdown[a].hitCategories['default'].sum);
  });

  let containerDiv = '';

  const makeHtmlForBreakdownFunc = function(sk: any) {
    if (sk.hitCategories && sk.hitCategories['default'].sum == 0) return '';

    const dmgPercentWidth = sk.percent ? `${Math.round(sk.percent)}%` : `2px`;

    const numOfColumns = 17;

    const gameData = getGameData();
    const skillIcon = gameData.Icons ? gameData.Icons[`skill_${sk.skillId}`] : false;
    let skillIconDiv = '';
    if (skillIcon) {
      skillIconDiv = `<img class="bdSkillIconImg" src="../../${skillIcon}" />`;
    }

    const hitCategoryKey0 = 'nonCrit';
    const hitCategoryKey1 = 'bCriticalHit';

    const dmgPercent = `${sk.percent}%`;
    let dmgSum = '-';
    let dmgDps = '-';
    let dmgAvg = '-';
    let dmgHitCat0Avg = '-';
    let dmgHitCat0Low = '-';
    let dmgHitCat0Hi = '-';
    let dmgHitCat1Sum = '-';
    let dmgHitCat1Avg = '-';
    let dmgHitCat1Low = '-';
    let dmgHitCat1Hi = '-';
    let dmgHitCat1Count = '-';
    let dmgHitCat1Rate = '-';
    let castSkillCount = '-';
    let accuracyMiss = '-';
    let hitCount = '-';
    let hpm = '-';
    let hps = '-';

    if (sk.hitCategories) {
      dmgDps = formatDamageNumber(sk.hitCategories['default'].dps);
      dmgSum = formatDamageNumber(sk.hitCategories['default'].sum);
      dmgAvg = formatDamageNumber(sk.hitCategories['default'].average);

      dmgHitCat0Avg = formatDamageNumber(sk.hitCategories[hitCategoryKey0].average);
      dmgHitCat0Low = formatDamageNumber(sk.hitCategories[hitCategoryKey0].low);
      dmgHitCat0Hi = formatDamageNumber(sk.hitCategories[hitCategoryKey0].high);

      dmgHitCat1Sum = formatDamageNumber(sk.hitCategories[hitCategoryKey1].sum);
      dmgHitCat1Avg = formatDamageNumber(sk.hitCategories[hitCategoryKey1].average);
      dmgHitCat1Low = formatDamageNumber(sk.hitCategories[hitCategoryKey1].low);
      dmgHitCat1Hi = formatDamageNumber(sk.hitCategories[hitCategoryKey1].high);
      dmgHitCat1Count = sk.hitCategories[hitCategoryKey1].count;
      dmgHitCat1Rate = sk.hitCategories[hitCategoryKey1].rate;

      const evadeCount = sk.hitCategories['default'].evadeCount;
      hitCount = sk.hitCategories['default'].count;
      const swings = hitCount + evadeCount;
      if (swings > 0) {
        accuracyMiss = `${(hitCount * 100 / (hitCount + evadeCount)).toFixed(1)}% (${evadeCount})`;
      }

      hpm = sk.hpm;
      hps = (hpm / 60).toFixed(2);
    }
    castSkillCount = sk.castSkillCount ? sk.castSkillCount : '-';

    let finalSkillName = sk.skillName;
    try {
      const tr = meterState.translationTable.skill[finalSkillName];
      finalSkillName = tr ? tr : finalSkillName;
    } catch (e) {
    }
    const displaySkillName =
        `<div>${finalSkillName}</div><div class="attackId">${sk.skillId}</div>`;

    return `
      <tr class="hoverHighlight">
        <td class="tdSkillIcon">${skillIconDiv}</td>
        <td class="tdName"><div>${displaySkillName}</div></td>
        <td>${dmgPercent}</td>
        <td>${dmgDps}</td>
        <td>${dmgSum}</td>
        <td>${dmgAvg}</td>

        <td>${dmgHitCat0Avg}</td>
        <td>${dmgHitCat0Low}</td>
        <td>${dmgHitCat0Hi}</td>

        <td>${dmgHitCat1Avg}</td>
        <td>${dmgHitCat1Low}</td>
        <td>${dmgHitCat1Hi}</td>
        <td>${dmgHitCat1Count}</td>

        <td>${dmgHitCat1Rate}%</td>

        <!--
        <td>${accuracyMiss}</td>
        -->
        <td>${hitCount}</td>
        <td>${hpm} (${hps})</td>
      </tr>
      <tr>
        <td colspan=${numOfColumns}>
          <div class="bdBar" style="width: ${dmgPercentWidth};"></div>
        </td>
      </tr>`;
  };

  let breakdownHtml = '';
  for (let i = 0; i < breakdownSortedKeys.length; i++) {
    const key = breakdownSortedKeys[i];
    breakdownHtml += makeHtmlForBreakdownFunc(breakdown[key]);

    for (let j = 0; j < breakdown[key].sortedKeys.length; j++) {
      // let kkey = breakdown[key].sortedKeys[j];
      // containerDiv.append(makeHtmlForBreakdownFunc(breakdown[key].subBreakdown[kkey]));
    }
  }
  breakdownHtml = `
    <table class="breakdownTable">
      <thead class="sticky">
        <tr>
          <th class="tdSkillIcon"></td>
          <th class="tdName" colspan=1>Skill</th>
          <th>Percent</th>
          <th>Dps</th>
          <th>Damage</th>
          <th>Average</th>

          <th>Norm Avg</th>
          <th>Norm Low</th>
          <th>Norm High</th>

          <th>Crit Avg</th>
          <th>Crit Low</th>
          <th>Crit High</th>
          <th>Crit Hit</th>

          <th>Crit %</th>

          <!--
          <th>Accuracy (Miss)</th>
          -->
          <th>Hits</th>
          <th>HPM (H/s)</th>
        </tr>
      </thead>
      <tbody class="doubleRow">
        ${breakdownHtml}
      </tbody>
    </table>`;
  containerDiv += breakdownHtml;

  const makeHtmlForCastOnlySkill = function(sk: any) {
    const gameData = getGameData();
    const skillIcon = gameData.Icons ? gameData.Icons[`skill_${sk.skillId}`] : false;
    let skillIconDiv = '';
    if (skillIcon) {
      skillIconDiv = `<img class="bdSkillIconImg" src="../../${skillIcon}" />`;
    }
    return `
      <tr class="hoverHighlight">
        <td class="tdSkillIcon">${skillIconDiv}</td>
        <td class="tdName"><div>${displaySkillName}</div></td>
        <td>${sk.castSkillCount}</td>
      </tr>`;
  };

  let castSkillHtml = '';
  for (const key in currentCastSkillCopy) {
    const skillName = currentCastSkillCopy[key].name;
    const castOnlyBreakdown = {
      'skillName' : skillName,
      'skillId' : key,
      'className' : className,
      'castSkillCount' : currentCastSkillCopy[key].count,
    };
    castSkillHtml += makeHtmlForCastOnlySkill(castOnlyBreakdown);
  }
  if (castSkillHtml != '') {
    castSkillHtml = `
    <table class="castSkillTable">
      <thead class="sticky">
        <tr>
          <th class="tdSkillIcon"></td>
          <th class="tdName" colspan=1>Other Skill</th>
          <th>Casts</th>
        </tr>
      </thead>
      <tbody class="singleRow">
        ${castSkillHtml}
      </tbody>
    </table>`;
  }
  if (castSkillHtml != '') {
    containerDiv += `<div class="tableSeparator"></div><div>${castSkillHtml}</div>`;
  }
  containerDiv = `<div>${containerDiv}</div>`;
  return containerDiv;
}

function renderBuffBreakdown(
    encounterStats: {[key: number]: EncounterStat}, encounterId: number, player: string) {
  const encStat = encounterStats[encounterId];
  const buffs = encounterStats[encounterId].Data[player].buffData;
  if (!buffs || !Object.keys(buffs).length) {
    return '';
  }

  const sortedKeys = [];
  for (const i in buffs) {
    sortedKeys.push(i);
  }

  sortedKeys.sort((a, b) => {
    const aval = buffs[a].accumulationTime;
    const bval = buffs[b].accumulationTime;
    return bval - aval;
  });

  let buffHtml = '';
  for (const sk in sortedKeys) {
    const i = sortedKeys[sk];
    const buff = buffs[i];
    let buffName = buff.name;

    try {
      const translated = meterState.translationTable.buff[buffName];
      buffName = translated ? translated : buffName;
    } catch {
    }
    if (buff.stack > 1) {
      buffName = `${buffName} (${buff.stack})`;
    }

    const buffTime = buff.accumulationTime;
    if (buffTime <= 0) {
      continue;
    }

    const upTimePercent = Math.floor((buffTime / encStat.Duration * 100));
    const upTimePercentWidth = upTimePercent != 0 ? `${upTimePercent}%` : `2px`;

    const gameData = getGameData();
    const buffIcon = gameData.Icons ? gameData.Icons[i] : false;
    let buffIconDiv = '';
    if (buffIcon) {
      buffIconDiv = `<img class="bdBuffIconImg" src="../../${buffIcon}" />`;
    }

    buffHtml += `
      <tr class="hoverHighlight">
        <td class="tdBuffIcon">${buffIconDiv}</td>
        <td class="tdName"><div>${buffName}</div><div class="buffId">${buff.buffId}</div></td>
        <td>${upTimePercent}%</td>
        <td>${msToStringFormat(buffTime)}</td>
      </tr>
      <tr>
        <td colspan=4>
          <div class="upTimeBar" style="width: ${upTimePercentWidth};"></div>
        </td>
      </tr>`;
  }
  buffHtml = `
    <table class="buffTable">
      <thead class="sticky">
        <tr>
          <th class="tdBuffIcon"></td>
          <th class="tdName">Buff/Debuff</th>
          <th>Up Time</th>
          <th>Buff Duration</th>
        </tr>
      </thead>
      <tbody class="doubleRow">
        ${buffHtml}
      </tbody>
    </table>
    `;
  return buffHtml;
}

function getDateFromEncounter(encounterId: number) {
  if (!encounterStats[encounterId] || !encounterStats[encounterId].StartTime) {
    return '';
  }

  const d = new Date(+encounterStats[encounterId].StartTime);
  let datestring = '';
  datestring += d.getFullYear() + '-';
  datestring += ('0' + (d.getMonth() + 1)).slice(-2) + '-';
  datestring += ('0' + d.getDate()).slice(-2);
  return datestring;
}

function playbackData(data: GameEvent[]) {
  currentEncounter = 0;
  encounterStats = {};
  meterState.bIsPlayback = true;
  processEvents(data);
  meterState.bIsPlayback = false;
  // in viewOnlyMode it should always end the last encounter
  tryEndCurrentEncounter(Number.MAX_VALUE);

  let encounterToRender = currentEncounter;
  for (let i = currentEncounter; i >= 0; i--) {
    if (encounterStats[i] && encounterStats[i].TotalDamageDealt > 0) {
      encounterToRender = i;
      break;
    }
  }

  meterState.viewOnlyModeTitle =
      `${getDateFromEncounter(encounterToRender)} ${meterState.viewOnlyModeTitle}`;
  sendMeterStateUpdate();

  currentEncounter = INVALID_ENCOUNTER;
  renderMeter(encounterToRender, true);
}

function isEncounterFinalized(encounterId: number, inNow: number = Date.now()) {
  const now = +inNow;
  if (!encounterStats[encounterId]) {
    return false;
  }

  if (encounterId != currentEncounter) {
    return true;
  }

  const stat = encounterStats[encounterId];

  const finalizeTime = encounterStats[encounterId].FinalizeTime;
  if (stat.StartTime > 0 && finalizeTime > 0 && now >= finalizeTime) {
    return true;
  }

  return false;
}

function renderPlayerBreakdown(data: any) {
  const encounterId = data.encounterId;
  const entityId = data.entityId;
  const currentStat = encounterStats[encounterId];
  const isCurrentClass = encounterId == currentEncounter ? 'currentEncounter' : 'oldEncounter';
  const isFinalizedClass = isEncounterFinalized(encounterId) ? ' finalizedEncounter' : '';
  const encounterDisplayName = getEncounterDisplayName(encounterId);

  const bossList = [];
  for (const i of currentStat.EnemyList) {
    if (isBoss(currentStat, i)) {
      bossList.push(i);
    }
  }
  bossList.sort((a, b) => {
    const aval = currentStat.Data[a].damageReceived;
    const bval = currentStat.Data[b].damageReceived;
    return Number(bval - aval);
  });

  let EnemyBuffDiv = '';
  for (const i in bossList) {
    const enemy = bossList[i];

    EnemyBuffDiv += `
      <table class="dpsTable EnemyTable">
        <thead>
          <tr>
            <th class="tdName">Boss</th>
            <th>Damage Received</th>
          </tr>
        </thead>
        <tbody class="tripleRow">
          <tr>
            <td class="tdName">${getEnemyDisplayName(enemy)}</td>
            <td>${formatDamageNumber(currentStat.Data[enemy].damageReceived)}</td>
          </tr>
        </tbody>
      </table>
      ${renderBuffBreakdown(encounterStats, encounterId, enemy)}
      <div class="tableSeparator"></div>
      `;
  }

  const breakdownWinHtml = `
        <div class="entryWrapper">
        <table class="encounterTable">
          <thead>
            <tr class="${isCurrentClass}${isFinalizedClass}">
              <th class="tdName" colspan=1>${encounterDisplayName}</th>
              <th>${formatDamageNumber(currentStat.TotalDamageDealt)}</th>
              <th>${formatDamageNumber(currentStat.TotalDps)}</th>
              <th>${msToStringFormat(currentStat.Duration)}</th>
            </tr>
          </thead>
        </table>
        </div>

        ${EnemyBuffDiv}

        <table class="dpsTable">
          <thead>
            <tr>
              <th></th>
              <th class="tdName">Player</th>
              <th>Percent</th>
              <th>Death</th>
              <th>Damage</th>
              <th>DPS</th>
              <th>Crit %</th>
            </tr>
          </thead>
          <tbody class="tripleRow">
            ${generateDpsEntry(encounterId, entityId, true, meterState.bDebugEnabled)}
          </tbody>
        </table>`;

  const playerName = currentStat.Data[entityId].damageData ?
      getPlayerName(currentStat.Data[entityId].damageData) :
      entityId;
  const title = `${playerName} -- ${encounterDisplayName}`;

  openBreakdown({
    title : title,
    html : breakdownWinHtml,
    meterState : meterState,
  });
}

/*
function fudgeData() {
  for (const i in allEventData) {
    if (allEventData[i].EventType == 'MeterEvent' && allEventData[i].TimestampMs == 1756757102402) {
      console.log(`fix ${allEventData[i].TimestampMs} clear current`);
      allEventData[i].Data = 'endCurrentEncounter';
    }
  }
}
*/

async function tryLoadMeterDataStream(argv: [ string ]) {
  if (argv.length <= 0) return;

  const filepath = argv[argv.length - 1];
  if (!filepath.toLowerCase().endsWith('.gz')) return;

  // enter ViewOnlyMode as long as we try to load a file, even if load failed
  meterState.bViewOnlyMode = true;
  sendMeterStateUpdate();

  browserWindow.webContents.send(
      'onAppData', 'loadingReason', {'icon' : true, 'text' : `Loading File ${filepath}`});

  // add file name to title
  const filename = path.basename(filepath);
  meterState.viewOnlyModeTitle = filename.slice(0, -3);

  try {
    await new Promise((resolve) => {
      // TODO: right now it ignores the version and signature of the file,
      // only takes the data array and stream them out one by one
      const stream = streamJson.loadStream(filepath);

      const gameEvents = [];
      stream.on('data', (d) => {
        Object.freeze(d);
        allEventData.push(d);

        for (const e of GameInterface.dataPreprocess([ d ])) {
          gameEvents.push(e);
        }
      });

      stream.on('end', () => {
        if (gameEvents.length) {
          playbackData(gameEvents);
        }

        // setting it here again because meterState might change during playback
        // this will tell main.ts if it should start backend once this function returns
        meterState.bViewOnlyMode = true;
        sendMeterStateUpdate();
      });
    });
  } catch (err) {
    console.err(err);
    meterState.bViewOnlyMode = true;
    browserWindow.webContents.send(
        'onAppData', 'loadingReason', {'icon' : false, 'text' : `Load File Failed`});
  }
}

async function setupAutoSaveFile(filepath: string = null) {
  if (meterState.bViewOnlyMode) return;

  if (filepath) {
    await allEventDataAutoSave.finishSave(filepath);
    return;
  }
  const now = Date.now();
  const initialMetaData = {
    TimestampMs : now,
    EventType : 'MeterLogMetaData',
    Data : {
      signature : GameInterface.getSignature(),
      version : meterState.version,
      timestamp : now,
    },
  };
  allEventDataAutoSave = new streamJson.AutoSaveToFile(tmpSaveDataPath, initialMetaData);

  for (const i in allEventData) {
    allEventDataAutoSave.provideData(allEventData[i]);
  }
}

function determineViewOnlyMode(argv) {
  if (argv.length > 0) {
    const filepath = argv[argv.length - 1];
    if (filepath.toLowerCase().endsWith('.gz')) {
      meterState.bViewOnlyMode = true;
    }
  }
}

async function run(window: BrowserWindow, options: any = {}) {
  browserWindow = window;
  startupOptions = options;
  Object.freeze(startupOptions);
  meterState.meterConfigPath =
      (startupOptions.meterConfigPath && startupOptions.meterConfigPath != '') ?
      startupOptions.meterConfigPath :
      defaultMeterConfigPath;
  meterState.bDebugEnabled = startupOptions.bDebugEnabled;
  meterState.bNoMeterWindow = startupOptions.bNoMeterWindow;
  meterState.version = startupOptions.version;
  loadMeterConfig(false);

  if (browserWindow) {
    browserWindow.on('moved', () => {
      saveWinLocation();
    });
    browserWindow.on('resized', () => {
      saveWinWidth();
    });
    browserWindow.webContents.send(
        'onAppData', 'loadingReason', {'icon' : true, 'text' : 'Initializing'});
  }

  sendDebugText(`argv: ${startupOptions.argv}`);

  determineViewOnlyMode(startupOptions.argv);

  if (GameInterface.initialize) {
    const res = await GameInterface.initialize();
    if (!res) {
      return;
    }
    if (GameInterface.getTranslationTable) {
      meterState.translationTable = GameInterface.getTranslationTable()[meterConfig.locale];
    }
  }

  await tryLoadMeterDataStream(startupOptions.argv);

  if (meterState.bViewOnlyMode) {
    // ViewOnlyMode early exit
    return;
  }

  // this load will resave the config
  loadMeterConfig();

  if (!meterState.bNoMeterWindow) {
    await setupAutoSaveFile();
    sendMeterStateUpdate();
  }

  const handler = (data) => {
    if (data) {
      if (data.length > 0) {
        nextSequence = data[data.length - 1].SequenceNumber + 1;
      }

      if (!meterState.bNoMeterWindow) {
        for (const d of data) {
          // make event immutable
          Object.freeze(d);
          allEventData.push(d);
          allEventDataAutoSave.provideData(d);
        }
      }

      const gameEvents: GameEvent[] = GameInterface.dataPreprocess(data);

      if (meterState.bNoMeterWindow) {
        // don't need to do the rest
        return;
      }

      if (gameEvents.length > 0) {
        processEvents(gameEvents);
      } else {
        tryEndCurrentEncounter(Date.now());
      }

      if (currentEncounter == 0 && !encounterStats[currentEncounter]) {
        encounterStats[currentEncounter] = NewEncounterStatEntry(currentEncounter);
      }
    }
  };

  setInterval(() => {
    let encounterToRender: number = currentEncounter;
    const bossOnlyEncounterId = getBossOnlyEncounterId(currentEncounter);
    if (meterConfig.preferShowBossOnlyEncounter &&
        encounterStats[bossOnlyEncounterId] != undefined) {
      encounterToRender = bossOnlyEncounterId;
    }
    renderMeter(encounterToRender);
  }, meterConfig.renderMeterInterval);

  if (startupOptions.bUseEventReadable) {
    // use eventReadable
    // console.log('using eventReadable');
    eventReadable = new Readable({read() {}});
    eventReadable.on('data', (data) => {
      handler([ JSON.parse(data) ]);
    });
  } else {
    // use legacy http server
    // console.log('using legacy web server');
    setInterval(() => {
      getGameEvent(nextSequence)
          .then(handler)
          .catch(
              (e) => {
                  // console.error(e);
              });
    }, 200);
  }

  if (isWindowValid(browserWindow)) {
    browserWindow.webContents.send(
        'onAppData', 'loadingReason', {'icon' : true, 'text' : 'Waiting For Packet Capture'});
  }
}

function loadMeterConfig(bSaveConfig = true) {
  try {
    const meterConfigPath = meterState.meterConfigPath;
    console.log(`loading meterConfig ${meterConfigPath}`);
    meterConfig = JSON.parse(JSON.stringify(DefaultMeterConfig));
    if (fs.existsSync(meterConfigPath)) {
      meterConfig = JSON.parse(fs.readFileSync(meterConfigPath).toString());
      if (isNaN(meterConfig.endCombatTimeout)) {
        meterConfig.endCombatTimeout = DefaultMeterConfig.endCombatTimeout;
      }
      if (isNaN(meterConfig.maxNumOfDisplayEnemy)) {
        meterConfig.maxNumOfDisplayEnemy = DefaultMeterConfig.maxNumOfDisplayEnemy;
      }
      for (const k of Object.keys(DefaultMeterConfig)) {
        if (meterConfig[k] == undefined) {
          meterConfig[k] = DefaultMeterConfig[k];
        }
      }
      if (!meterConfig.renderMeterInterval) {
        meterConfig.renderMeterInterval = DefaultMeterConfig.renderMeterInterval;
      }
    }
    if (bSaveConfig) {
      saveMeterConfig();
    }
  } catch {
  }

  if (browserWindow && meterConfig.windowLocation) {
    const loc = meterConfig.windowLocation;
    browserWindow.setPosition(loc.x, loc.y);
  }

  if (browserWindow && meterConfig.windowWidth) {
    const w = meterConfig.windowWidth;
    const [unused, h] = browserWindow.getSize();
    browserWindow.setSize(Math.round(w), Math.round(h));
  }

  if (app.isPackaged) {
    // packaged app don't load dev config
    return;
  }

  try {
    const meterConfigDevPath = path.join(getAppInstalledPath(), 'meterConfigDev.json');
    if (fs.existsSync(meterConfigDevPath)) {
      const meterConfigDev = JSON.parse(fs.readFileSync(meterConfigDevPath).toString());
      for (const i in meterConfigDev) {
        meterConfig[i] = meterConfigDev[i];
        console.log(`meterConfigDev[${i}] = ${meterConfigDev[i]}`);
      }
    }
  } catch {
  }
}

// TODO: combine with unified settings
function saveWinLocation() {
  if (!browserWindow) return;

  const [x, y] = browserWindow.getPosition();
  const loc = meterConfig.windowLocation;
  if (loc && loc.x == x && loc.y == y) {
    return;
  }
  meterConfig.windowLocation = {x : x, y : y};
  saveMeterConfig();
}

function saveWinWidth() {
  if (!browserWindow) return;
  const [w, h] = browserWindow.getSize();
  const windowWidth = meterConfig.windowWidth;
  if (windowWidth == w) {
    return;
  }
  meterConfig.windowWidth = w;
  saveMeterConfig();
}

function saveMeterConfig() {
  if (meterState.bNoMeterWindow || meterState.bViewOnlyMode) return;

  meterConfig.version = startupOptions.version;
  fs.writeFileSync(meterState.meterConfigPath, JSON.stringify(meterConfig, null, '  '));
}

function setMeterConfig(key: string, value: any) {
  if (key == 'resetCooldownWin') {
    openCooldownWin(true);
    return;
  }

  const old = meterConfig[key];
  meterConfig[key] = value;

  saveMeterConfig();

  const refreshMeterForKeys = [
    'hideNames',
    'srShowSeasonLevel',
    'srShowSeasonStrength',
  ];
  if (refreshMeterForKeys.includes(key) && old != value) {
    renderMeter(renderedEncounter);
  }
}

function setRenderedEncounter(data: number) {
  renderedEncounter = data;
}

function meterEndCurrentEncounter(TimestampMs: number = Date.now()) {
  if (!encounterStats[currentEncounter]) {
    return;
  }
  const ts = +TimestampMs;
  const endTime = encounterStats[currentEncounter].EndTime;
  encounterStats[currentEncounter].FinalizeTime = endTime > 0 ? endTime : ts;
  encounterEnd(ts);
  renderMeter(currentEncounter, true);
}

function meterClearEncounters(bCurrentOnly: boolean, TimestampMs: number) {
  if (!bCurrentOnly) {
    if (meterState.bViewOnlyMode) {
      console.error('clearEncountersAll in ViewOnlyMode');
      return;
    }

    currentEncounter = 0;
    encounterStats = {};

    const lastEvent = allEventData[allEventData.length - 1];
    if (lastEvent.EventType == 'MeterEvent' && lastEvent.Data == 'clearEncountersAll') {
      // fast path
      allEventData = [];
    } else {
      // remove only events that are older than TimestampMs
      let i = allEventData.length - 1;
      for (; i >= 0; i--) {
        if (allEventData[i].EventType == 'MeterEvent' &&
            allEventData[i].Data == 'clearEncountersAll') {
          i++;
          break;
        }
      }
      allEventData = allEventData.slice(i);
    }

    (async () => {
      await setupAutoSaveFile();
      enqueMeterStateSnapshot();
    })();
  }
  encounterStats[currentEncounter] = NewEncounterStatEntry(currentEncounter);
  const boss = getBossOnlyEncounterId(currentEncounter);
  if (encounterStats[boss]) {
    delete encounterStats[boss];
  }
  renderMeter(currentEncounter, true);
}

function processMeterEvent(event: GameEvent) {
  if (event.EventType != 'MeterEvent') {
    return;
  }

  if (event.Data == 'endCurrentEncounter') {
    meterEndCurrentEncounter(event.TimestampMs);
  }
  if (event.Data == 'clearEncountersCurrent') {
    meterClearEncounters(true, event.TimestampMs);
  }
  if (event.Data == 'clearEncountersAll') {
    meterClearEncounters(false, event.TimestampMs);
  }
  if (event.Data == 'unpause') {
    renderMeter(currentEncounter, true);
  }
  if (event.Data == 'enableDummyMode') {
    meterState.bDummyMode = true;
    endCurrentEncounter();
    sendMeterStateUpdate();
  }
  if (event.Data == 'disableDummyMode') {
    meterState.bDummyMode = false;
    endCurrentEncounter();
    sendMeterStateUpdate();
  }

  if (event.Data == 'meterStateSnapshot') {
    const snapshot = JSON.parse(event.ExtraData);
    for (const k in snapshot) {
      meterState[k] = snapshot[k];
    }
    sendMeterStateUpdate();
  }
}

function enqueMeterStateSnapshot() {
  // only snapshot necessary properties
  const persistentBuffsCopy = JSON.parse(JSON.stringify(meterState.persistentBuffs));
  const snapshot = {
    'bDummyMode' : meterState.bDummyMode,
    'persistentBuffs' : persistentBuffsCopy,
  };

  const event: GameEvent = {
    'TimestampMs' : Date.now(),
    'SequenceNumber' : 0,
    'EventType' : 'MeterEvent',
    'Data' : 'meterStateSnapshot',
    'ExtraData' : JSON.stringify(snapshot)
  };
  enqueEvent(event);
}

function enqueEvent(event: GameEvent) {
  Object.freeze(event);
  allEventData.push(event);
  if (allEventDataAutoSave) {
    allEventDataAutoSave.provideData(event);
  }
  processEvents([ event ]);
}

function enqueMeterEvent(type: string) {
  const event: GameEvent =
      {'TimestampMs' : Date.now(), 'SequenceNumber' : 0, 'EventType' : 'MeterEvent', 'Data' : type};

  enqueEvent(event);
}

function endCurrentEncounter() {
  enqueMeterEvent('endCurrentEncounter');
}

function clearEncounters(bCurrentOnly: boolean) {
  if (bCurrentOnly) {
    enqueMeterEvent('clearEncountersCurrent');
  } else {
    enqueMeterEvent('clearEncountersAll');
  }
}

function unpauseMeter() {
  enqueMeterEvent('unpause');
}

function handleRenderEncounter(data: any) {
  let encounterId = getBossOnlyEncounterId(Number(data.encounterId));
  if (!isNaN(encounterId)) {
    encounterId = data.bossOnly ? getBossOnlyEncounterId(encounterId) :
                                  getNonBossOnlyEncounterId(encounterId);
    renderMeter(encounterId, false);
  }
}

function dummyModeToggle() {
  const val = !meterState.bDummyMode;
  if (val) {
    enqueMeterEvent('enableDummyMode');
  } else {
    enqueMeterEvent('disableDummyMode');
  }
  sendMeterStateUpdate();
}

function sendMeterStateUpdate() {
  try {
    if (browserWindow) {
      browserWindow.webContents.send('onAppData', 'meterState', meterState);
    }
  } catch (e) {
    console.log('updateMeterState exception');
    console.log(e);
  }
}

function sendDebugText(text: string) {
  if (browserWindow) {
    browserWindow.webContents.send('onAppData', 'debugText', text);
  }
}

function shouldStartBackend() {
  return meterState.bViewOnlyMode == false;
}

function shouldStartMeterHotkey() {
  return !meterState.bViewOnlyMode && meterConfig.disableMeterHotkey != true;
}

export const meter = {
  'run' : run,
  'shouldStartBackend' : shouldStartBackend,
  'shouldStartMeterHotkey' : shouldStartMeterHotkey,
  'downloadData' : downloadData,
  'processUploadFiles' : () => {},
  'renderEncounter' : handleRenderEncounter,
  'renderPlayerBreakdown' : renderPlayerBreakdown,
  'getMeterState' : () => meterState,
  'getMeterConfig' : () => meterConfig,
  'setMeterConfig' : setMeterConfig,
  'setRenderedEncounter' : setRenderedEncounter,
  'endCurrentEncounter' : endCurrentEncounter,
  'clearEncounters' : clearEncounters,
  'unpauseMeter' : unpauseMeter,
  'dummyModeToggle' : dummyModeToggle,
  'processEvents' : processEvents,
  'getEventReadable' : () => eventReadable,
};
