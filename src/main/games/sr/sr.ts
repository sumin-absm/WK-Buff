import {app, dialog} from 'electron';

import {cooldownWinHandleBuff} from '../../cooldownWin';
import {IsDamageEventByMe, TargetType} from '../../datastructs';
import {meter} from '../../meter';
import {timesyncAddTimestamp, timesyncAdjustTime} from '../../timesync';

import {installBuffPacketOrderFix} from './buffPacketOrder';
import srGameData from './srGameData.json';
import {checkBuffWhiteList, installTimedBuffRemovalHook, srserverShim} from './srserverShim';

const gameData: GameData = srGameData;

const buffsUseCreateTime = [
  3002412,  // 梦幻之箭CD
  3002011,  // 幻想冲击CD
];

// buffs with specific stacks to track, every other stack will be ignored and every other buffs will
// ignore its stack value
const buffsStacksTrack = {
  // 追击之力 2 stack
  '2205591' : [ 2 ],
  // 神影 5 stack
  '2205271' : [ 5 ],

  // 9999 stack doesn't exist, use it to disable

  '3002411' : [ 9999 ],  // 梦幻之箭Stacks
  '3002413' : [ 9999 ],  // 梦幻之箭 reset CD

  // "During this period, \"Arcane! Time Acceleration Decree\" cannot be added again"
  '2110056' : [ 9999 ],  // cd for tina? anyways don't show this on buff breakdown
};

/*
const AvailableBuffs = {
  '1431' : {
    name : '风怒',
    duration : 15 * 1000,
  },
  '149907' : {
    name : '风怒',
    duration : 15 * 1000,
  },
};

function makeBuffEvent(target: string, buff: string, TimestampMs: number) {
  if (AvailableBuffs[buff]) {
    const gameEvent: GameEvent = {
      'TimestampMs' : TimestampMs,
      'SequenceNumber' : 0,
      'EventType' : '',
      'Data' : {},
    };

    const duration = Number(AvailableBuffs[buff].duration);
    gameEvent['EventType'] = 'BuffAdd';
    gameEvent['Data'] = {
      'CharacterId' : target,
      'Buff' : AvailableBuffs[buff].name,
      'Duration' : duration,
      'DebounceMs' : 1000,
    };

    return gameEvent;
  }
  return undefined;
}

function buffFromEvent(RawEvent: GameEvent) {
  if (RawEvent.EventType == 'Damage') {
    const skillId = RawEvent.Data.SkillID.toString();
    if (skillNames.skill_names[skillId]) {
      if (AvailableBuffs[skillId]) {
        return makeBuffEvent(RawEvent.Data.CharacterId, skillId, RawEvent.TimestampMs);
      }
    }
  }
  return undefined;
}
*/

function getClassBySkillId(skillId: number) {
  switch (skillId) {
    case 1241:
      return '射线';
    case 2307:
    case 2361:
    case 55302:
      return '协奏';
    case 20301:
      return '愈合';
    case 1518:
    case 1541:
    case 21402:
      return '惩戒';
    case 2306:
      return '狂音';
    case 120901:
    case 120902:
      return '冰矛';
    case 1714:
    case 1734:
      return '居合';
    case 44701:
    case 179906:
      return '月刃';
    case 220106:
    case 220112:
    case 2203622:
      return '鹰弓';
    case 2292:
    case 1700820:
    case 1700825:
    case 1700827:
      return '狼弓';
    case 1419:
      return '空枪';
    case 1405:
    case 1418:
      return '重装';
    case 2405:
      return '防盾';
    case 2406:
      return '光盾';
    case 199902:
      return '岩盾';
    case 1930:
    case 1931:
    case 1934:
    case 1935:
      return '格挡';
    case 1605:
      return '无相';
    case 1606:
      return '赤红';
  }
  return undefined;
}

function isInBuffBlacklist(RawEvent: GameEvent) {
  const data = buffBlacklist[RawEvent.Data.Buff.toString()];
  const stack = RawEvent.Data.Stack;
  if (data) {
    if (data.Stack && stack && data.Stack.includes(stack)) {
      return true;
    }
  }
  return false;
}

function processBuffFilter(RawEvent: GameEvent) {
  const buffId = RawEvent.Data.Buff.toString();

  if (!checkBuffWhiteList(Number(buffId))) {
    return false;
  }

  const stacksToTrack = buffsStacksTrack[buffId];
  if (stacksToTrack) {
    if (!stacksToTrack.includes(RawEvent.Data.Stack)) {
      return false;
    }
    return true;
  }

  RawEvent.Data.Stack = 1;
  return true;
}

function processDamageReceiverName(RawEvent: GameEvent) {
  RawEvent.Data.TargetType = RawEvent.Data.DamageReceiverName.search(/\(player\)$/) != -1 ?
      TargetType.Player :
      TargetType.Enemy;
  RawEvent.Data.DamageReceiverName =
      RawEvent.Data.DamageReceiverName.replace(/(.+)#[0-9]+\(enemy\)/g, '$1');
}

function processRorola(RawEvent: GameEvent) {
  // rorola's buff goes on the target but in order to track its uptime we will manually swapping
  // fireUuid and targetId
  if (+RawEvent.Data.Buff == 2110111) {
    const tmpTargetId = RawEvent.Data.CharacterId;
    RawEvent.Data.CharacterId = RawEvent.Data.ExtraData.fireUuid;
    RawEvent.Data.ExtraData.fireUuid = tmpTargetId;
  }
}

function processBuff(RawEvent: GameEvent) {
  // buffs needs to use original create time, because it's a buff that reduces remaining CD
  // these are s2 armband skills
  if (buffsUseCreateTime.includes(+RawEvent.Data.Buff) && RawEvent.Data.ExtraData &&
      RawEvent.Data.ExtraData.createTime) {
    RawEvent.TimestampMs = RawEvent.Data.ExtraData.createTime;
  }

  processRorola(RawEvent);

  /* old timesync that uses buff timestamp, which is unreliable
  } else if (RawEvent.Data.ExtraData.localTimestamp) {
    const buffUseLocalTimeThreshold = 5000;
    // other buffs uses localTimestamp if dt is lower than threshold
    const dt = Number(RawEvent.Data.ExtraData.localTimestamp) - Number(RawEvent.TimestampMs);
    if (dt != 0 && Math.abs(dt) < buffUseLocalTimeThreshold) {
      timesyncAddTimestamp(RawEvent.TimestampMs, RawEvent.Data.ExtraData.localTimestamp);
    }
  }
  */

  RawEvent.TimestampMs = timesyncAdjustTime(RawEvent.TimestampMs);

  // remove dups
  // there are 2 separate wind fury buff, make them use the same id
  // "2205561": "风怒",
  // "2205161": "风怒",
  if (RawEvent.Data.Buff == 2205161) {
    RawEvent.Data.Buff = 2205561;
  }

  // ignore refresh event for 3002411 梦幻之箭Stacks
  if (RawEvent.Data.Buff == 3002411 &&
      String(RawEvent.Data.ExtraData.patternName).startsWith('BuffInfo_Refresh')) {
    return false;
  }

  return true;
}

function cooldownWinProcessBuff(RawEvent: GameEvent) {
  if (!RawEvent.Data.bIsMe && !RawEvent.Data.bIsFromMe) return;
  cooldownWinHandleBuff({
    startTime : RawEvent.TimestampMs,
    id : RawEvent.Data.Buff,
    duration : RawEvent.Data.Duration,
    stack : RawEvent.Data.Stack,
    bIsMe : RawEvent.Data.bIsMe,
    bIsFromMe : RawEvent.Data.bIsFromMe,
    extraData : RawEvent.Data.ExtraData,
  });
}

function dataPreprocessSingle(RawEvent: GameEvent) {
  if (RawEvent.EventType == 'Damage') {
    const cls = getClassBySkillId(RawEvent.Data.SkillID)
    RawEvent.Data.ClassId = cls ? cls : RawEvent.Data.ClassId;

    processDamageReceiverName(RawEvent);
    processCharacterName(RawEvent);

    const name = srGameData.skill_names[RawEvent.Data.SkillID.toString()];
    if (name) {
      const newEvent = RawEvent;
      newEvent.Data.SkillName = name;
      return newEvent;
    }
  } else if (RawEvent.EventType == 'BuffAdd') {
    if (!processBuff(RawEvent)) {
      return undefined;
    }
    cooldownWinProcessBuff(RawEvent);

    if (!processBuffFilter(RawEvent)) {
      return undefined;
    }

    const name = srGameData.buff_names[RawEvent.Data.Buff.toString()];

    // add BuffName, BuffId field
    RawEvent.Data.BuffId = RawEvent.Data.Buff;
    RawEvent.Data.BuffName = name ? name : RawEvent.Data.BuffId;

  } else if (RawEvent.EventType == 'EntityAttribute') {
    // console.log(`EntityAttribute: ${JSON.stringify(RawEvent.Data)}`);
    return undefined;
  }
  return RawEvent;
}

function dataPreprocess(origData: GameEvent[]) {
  // make a copy
  const data = JSON.parse(JSON.stringify(origData));

  const outData: GameEvent[] = [];

  for (const event of data) {
    const d = dataPreprocessSingle(event);
    if (d != undefined) {
      outData.push(d);
    }
  }
  return outData;
}

function getGameData() {
  return gameData;
}

function getSignature() {
  return 'starres';
}

async function startSrserver() {
  try {
    // PacketProcessor loads the native decoder from the unpacked ASAR path.
    const protoPath = require.resolve('srserver/bin/proto').replace(/([\\/])app\.asar([\\/])/, '$1app.asar.unpacked$2');
    installBuffPacketOrderFix(require(protoPath).Proto);
    installTimedBuffRemovalHook(require('srserver/algo/packet'));
    require('srserver')(srserverShim);
  } catch (e) {
    console.error(e);
    dialog.showMessageBox({
      message : 'Could not start the game backend.',
      detail : 'Check that .NET 10 Runtime (Windows x64) and Npcap are installed.\n' +
          'https://dotnet.microsoft.com/en-us/download/dotnet/10.0\nhttps://npcap.com/#download',
    });
    app.quit();
  }
}

async function initialize() {
  const meterConfig = meter.getMeterConfig();
  if (meter.shouldStartBackend()) {
    startSrserver();
  }
  return true;
}

function updateClassId(currentClassId: string, event: GameEvent) {
  const baseClassIds = [
    '',
    '未知',
    '雷影剑士',
    '冰魔导师',
    '青岚骑士',
    '森语者',
    '巨刃守护者',
    '神射手',
    '神盾骑士',
    '灵魂乐手',
    '涤罪恶火·战斧',
  ];
  let classId = currentClassId;
  let className = currentClassId;
  if (!currentClassId || !baseClassIds.includes(event.Data.ClassId)) {
    classId = event.Data.ClassId;
    className = classId;
  }
  return {classId, className};
}

function processCharacterName(event: GameEvent) {
  if (event.Data.CharacterName == undefined || event.Data.CharacterName == '') {
    event.Data.CharacterName = event.Data.CharacterId;
  }
  event.Data.ClassId = event.Data.ClassId == '未知' ? undefined : event.Data.ClassId;
  if (event.Data.CharacterName == event.Data.CharacterId) {
    return;
  }
  if (event.Data.GearScore && event.Data.ClassId) {
    return;
  }

  // legacy processing
  const playerName = event.Data.CharacterName;

  const regexPlayerName: RegExp =
      /([0-9]+ )?\[(?<class>.+?)\] (?<charName>.+) \((?<gearScore>[0-9]+)\)/g;
  const matches = [...playerName.matchAll(regexPlayerName) ];
  if (matches.length > 0) {
    event.Data.CharacterName = matches[0].groups.charName;
    event.Data.GearScore = matches[0].groups.gearScore;
    const classId = matches[0].groups.class;
    event.Data.ClassId = classId;

    if (event.Data.ClassId) {
      event.Data.ClassName = event.Data.ClassId;
    }
  }
}

function getTranslationTable() {
  return srGameData.translations;
}

export const GameInterface = {
  'getSignature' : getSignature,
  'dataPreprocess' : dataPreprocess,
  'initialize' : initialize,
  'getGameData' : getGameData,
  'getTranslationTable' : getTranslationTable,
  'updateClassId' : updateClassId,
};
