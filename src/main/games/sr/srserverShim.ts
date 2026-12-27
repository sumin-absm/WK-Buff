import {app} from 'electron';
import Long from 'long';

import {getIpToProcMap, updateIpToProcMap} from '../../ipToProcMap';
import {sendMechHelperPositions} from '../../mechHelper';
import {meter, unixTimeToLocalString} from '../../meter';
import {updateStat} from '../../statWindow';
import {timesyncAddTimestamp, timesyncAdjustTime} from '../../timesync';

import {buffRequireFireMatchTarget, getBuffWhitelist} from './buffWhitelist';
import {liveBuffs} from './liveBuffs';
import {cooldownWinMode} from '../../cooldownWinMode';
import {createTimedBuffTracker, isBuffRemoval, phantomArrowStackId, statSymphonyBuffs, timedBuffIds} from './timedBuffs';

const db = {
  entityPositions : {},
  entities : {},
  buffs : {},
};

export function getDb() {
  return db;
}

export function getEntityName(entityId) {
  entityId = entityId.toString();
  return (db.entities[entityId] && db.entities[entityId].name) ? db.entities[entityId].name :
                                                                 entityId;
}

const buffsCleanupMinIntervalMs = 10000;

String.prototype.padToLen =
    function(toLength, padLeft = true) {
  if (padLeft) {
    return this.padStart(toLength).slice(0 - toLength);
  } else {
    return this.padEnd(toLength).slice(0 - toLength);
  }
}

function newDamageEvent(
    ts, characterId, characterInfo, target, isPlayer, damage, heal, skill, critical, luckyHit) {
  let characterName = '';
  let classId = undefined;
  let gearScore = undefined;
  let seasonLevel = undefined;
  let seasonStrength = undefined;
  if (typeof (characterInfo) == 'string') {
    characterName = characterInfo;
  } else {
    classId = characterInfo.classId;
    gearScore = characterInfo.gearScore;
    characterName = characterInfo.actorName;
    seasonLevel = characterInfo.seasonLevel;
    seasonStrength = characterInfo.seasonStrength;
  }
  const isMe = currentUserUuid.shiftRight(16).toString() == characterId;
  if (isPlayer && Number(damage) > 0 && isCurrentPlayer(characterId)) {
    for (const fn of Object.values(shimEventHooks.combatHit)) fn();
  }
  const e = {
    'TimestampMs' : ts,
    'SequenceNumber' : 0,
    'EventType' : 'Damage',
    'Data' : {
      'CharacterId' : characterId,
      'CharacterName' : characterName,
      'ActorName' : characterName,
      'ClassId' : classId,
      'GearScore' : gearScore,
      'bIsPlayer' : isPlayer,
      'bIsEnemy' : !isPlayer,
      'bIsMe' : isMe,
      'DamageReceiverName' : target,
      'Damage' : damage,
      'Heal' : heal,
      'AttackID' : '0',
      'SkillID' : skill,

      'bCriticalHit' : critical,
      'bLuckyHit' : luckyHit,
      'bEvade' : false,

      'ExtraData' : {
        'SeasonLevel' : seasonLevel,
        'SeasonStrength' : seasonStrength,
      },
    }
  };
  pushEvent(e);
}

function deadEvent(ts, characterId) {
  if (isCurrentPlayer(characterId)) {
    for (const fn of Object.values(shimEventHooks.combatEnd)) fn('Death');
    liveBuffs.clear();
    notifyLive();
    timedBuffTracker.clear({keepVigorCooldown:true});
  }
  const e = {
    'TimestampMs' : ts,
    'SequenceNumber' : 0,
    'EventType' : 'Dead',
    'Data' : {
      'CharacterId' : characterId,
    }
  };
  pushEvent(e);
}

export function checkBuffWhiteList(buffId) {
  const list = getBuffWhitelist();
  return list.includes(buffId);
}

function shouldFilterBuff(ts, targetId, buffId, layer, createTime, duration, extraData) {
  if (!checkBuffWhiteList(buffId)) return true;

  // Phantom Arrow BuffEffectBuffChanges gives wrong stack count (layer)
  if (buffId == 3002411 && extraData.logicEffectType == 'BuffEffectBuffChanges') return true;

  // some buff will have wrong duration if its fireUuid is not the same as target
  if (buffRequireFireMatchTarget.includes(buffId) &&
      targetId.toString() != extraData.fireUuid.toString())
    return true;

  // TODO: handle BuffEventRemove too
  if (extraData.type != 'BuffEventAddTo' && extraData.type != 'BuffEventRemoveLayer') return true;

  return false;
}

function shouldCleanupBuffs(ts) {
  if (db.buffsLastCleanupTime == undefined) return true;
  return ts - db.buffsLastCleanupTime > buffsCleanupMinIntervalMs;
}

function cleanupBuffs(ts) {
  if (!db.buffs) return;

  for (const targetId of Object.keys(db.buffs)) {
    const buffs = db.buffs[targetId];
    for (const buffId of Object.keys(buffs)) {
      const expTime = timesyncAdjustTime(buffs[buffId].createTime + buffs[buffId].duration);
      if (ts > expTime) {
        delete buffs[buffId];
      }
    }
  }

  db.buffsLastCleanupTime = ts;
}

const onNewBuffCallbacks = [];
function addBuffToDb(ts, targetId, buffId, layer, timestampToUse, duration, extraData) {
  if (shouldCleanupBuffs(ts)) {
    cleanupBuffs(ts);
  }

  if (db.buffs[targetId] == undefined) {
    db.buffs[targetId] = {};
  }

  db.buffs[targetId][buffId.toString()] = {
    createTime : timestampToUse,
    endTime : timestampToUse + duration,
    fireUuid : extraData.fireUuid.toString(),
    duration : duration,
    layer : layer,
  }

  for (const callback of onNewBuffCallbacks) {
    callback(targetId, buffId, db.buffs);
  }
}

export function onNewBuff(callback) {
  onNewBuffCallbacks.push(callback);
}

function isCurrentPlayer(targetId: unknown) {
  return !currentUserUuid.isZero() &&
      (currentUserUuid.toString() === String(targetId) ||
       currentUserUuid.shiftRight(16).toString() === String(targetId));
}

export const timedBuffTracker = createTimedBuffTracker(() => {
  for (const callback of Object.values(shimEventHooks.timedBuffEvent)) callback();
});

const symphonyIds = new Set(statSymphonyBuffs.map(buff => buff.id));
const instanceRenewals = new Set(['1', '3', '5', 'BuffEventAddTo', 'BuffEventReplace', 'BuffEventStackLayer']);

function notifyLive(id?: string) {
  for (const fn of Object.values(shimEventHooks.liveBuffEvent)) fn(id);
}

function newBuffEvent(ts, targetId, buffId, layer, createTime, duration, extraData) {
  if (isCurrentPlayer(targetId)) {
    const isAdd = extraData?.logicEffectType === 'BuffEffectAddBuffs';
    const isChange = extraData?.logicEffectType === 'BuffEffectBuffChanges';
    const id = (isChange ? timedBuffTracker.idForInstance(extraData?.buffUuid) : undefined) || String(buffId);
    const isRefresh = isChange || ['5', 'BuffEventStackLayer'].includes(String(extraData?.type)) ||
        String(extraData?.patternName).startsWith('BuffInfo_Refresh');
    if (cooldownWinMode && (isAdd || isChange)) {
      const changed = liveBuffs.observe(String(buffId), extraData.buffUuid, ts,
          timesyncAdjustTime(Number(isChange ? extraData.changeCreateTime : createTime)), duration, layer, isChange);
      if (changed) notifyLive(changed);
    }
    if (id && timedBuffIds.includes(id)) {
      timedBuffTracker.update({
        id,
        receivedAt : ts,
        startTime : timesyncAdjustTime(Number(createTime)),
        changeTime : extraData?.changeCreateTime ? timesyncAdjustTime(Number(extraData.changeCreateTime)) : undefined,
        duration,
        instance : extraData?.buffUuid,
        type : isAdd ? 'BuffEventAddTo' : extraData?.type,
        isAdd,
        isRefresh,
        layer,
        count : extraData?.count,
      });
    }
  }
  if (!duration || duration == 0 || !buffId) return;

  const printBuffEvent = () => {
    if (!meter.getMeterState().bDebugEnabled) return;

    let msg = unixTimeToLocalString(Date.now());
    const targetName = getEntityName(targetId);
    const fireName = getEntityName(extraData.fireUuid.toString());
    msg += ' |';
    msg += `  p: ${extraData.patternName ? extraData.patternName : '  '}`;
    msg += `  type: ${extraData.type.padToLen(15)}`;
    msg += `  logic: ${extraData.logicEffectType.padToLen(10)}`;
    msg += `  tgt: ${targetName.padToLen(10)}`;
    msg += '  fir:' + fireName.padToLen(10);
    msg += '  bId:' + buffId.toString().padToLen(10);
    msg += `  stk:(${layer.toString().padToLen(2)})`;
    msg += '  dur:' + duration.toString().padToLen(7);
    let count = '  ';
    if (extraData.count != undefined) count = extraData.count;
    msg += `  cnt:${count.toString().slice(-3)}`;
    if (extraData.localTimestamp && extraData.createTime) {
      const dt = (extraData.localTimestamp - extraData.createTime) / 1000;
      msg += '  dt: ' + ('        ' + dt.toString()).slice(-8) + 's';
      msg += `  cre:[${unixTimeToLocalString(extraData.createTime)}]`;
      if (extraData.changeCreateTime)
        msg += `  chgT:[${unixTimeToLocalString(extraData.changeCreateTime)}]`;
      if (extraData.level) msg += `  lv:${extraData.level}`;
    }
    // if (buffId == 2205271) msg = 'ShenYing ' + msg;
    console.log(msg);
  };

  const meterConfig = meter.getMeterConfig();
  let bShouldPrintBuff = meterConfig.debugPrintBuffOfPlayer || meterConfig.debugPrintBuffOfBuffId;
  if (meterConfig.debugPrintBuffOfPlayer) {
    bShouldPrintBuff &= targetId == meterConfig.debugPrintBuffOfPlayer.toString() ||
        extraData.fireUuid.toString() == meterConfig.debugPrintBuffOfPlayer.toString();
  }

  if (meterConfig.debugPrintBuffOfBuffId) {
    bShouldPrintBuff &= meterConfig.debugPrintBuffOfBuffId.toString() == buffId.toString();
  }

  /*
  if (meterConfig.debugPrintBuffOfPlayer &&
      meterConfig.debugPrintBuffOfPlayer.toString() == '123456789') {
    bShouldPrintBuff = true;
  }
  */

  if (bShouldPrintBuff) {
    printBuffEvent();
  }

  if (shouldFilterBuff(ts, targetId, buffId, layer, createTime, duration, extraData)) return;

  let timestampToUse = createTime;
  if (extraData && extraData.changeCreateTime) {
    timestampToUse = extraData.changeCreateTime;
  }

  extraData.fireUuid = extraData.fireUuid.toString();
  const isMe = currentUserUuid.shiftRight(16).toString() == targetId;
  const isFromMe = currentUserUuid.shiftRight(16).toString() == extraData.fireUuid;
  const e = {
    'TimestampMs' : timestampToUse,
    'SequenceNumber' : 0,
    'EventType' : 'BuffAdd',
    'Data' : {
      'CharacterId' : targetId,
      'bIsMe' : isMe,
      'bIsFromMe' : isFromMe,
      'Buff' : buffId.toString(),
      'Stack' : layer,
      'Duration' : duration,
      'DebounceMs' : 0,
      'ExtraData' : extraData,
    }
  };

  addBuffToDb(ts, targetId, buffId, layer, timestampToUse, duration, extraData);

  pushEvent(e);
}

let currentUserUuid = Long.ZERO;
function currentUserUuidHook(uuid) {
  const changed = !currentUserUuid.eq(uuid);
  currentUserUuid = uuid;
  if (changed) {
    for (const fn of Object.values(shimEventHooks.combatEnd)) fn('Character changed');
    liveBuffs.clear();
    timedBuffTracker.clear();
    notifyLive();
  }
}

let buffRemovalHookInstalled = false;
export function installTimedBuffRemovalHook(PacketProcessor) {
  if (buffRemovalHookInstalled) return;
  // srserver's newBuffEvent only forwards add/change records. Bare removals carry
  // an instance UUID without a base ID in the already-decoded buff effects.
  const processBuffInfos = PacketProcessor.prototype._processBuffInfos;
  if (typeof processBuffInfos !== 'function') return;
  PacketProcessor.prototype._processBuffInfos = function(delta, targetUuid) {
    const effects = delta?.BuffEffect?.BuffEffects ?? [];
    const isInstanceRenewal = effect => !effect.HasLogicEffect && instanceRenewals.has(String(effect.Type)) &&
        !effect.BuffEffectAddBuffs?.length && !effect.BuffEffectBuffChanges?.length;
    if (!effects.some(effect => effect.BuffUuid && (isBuffRemoval(effect.Type) || isInstanceRenewal(effect)))) {
      return processBuffInfos.call(this, delta, targetUuid);
    }
    const target = delta.Uuid || delta.BuffEffect.Uuid || targetUuid;
    for (const effect of effects) {
      const owner = effect.HostUuid && effect.HostUuid !== '0' ? effect.HostUuid : target;
      if (isCurrentPlayer(owner)) {
        const receivedAt = Date.now();
        const changeTime = timesyncAdjustTime(Number(effect.TriggerTime));
        if (isBuffRemoval(effect.Type)) {
          const removed = liveBuffs.remove(effect.BuffUuid, changeTime);
          if (removed) notifyLive(removed);
          timedBuffTracker.removeInstance(effect.BuffUuid, receivedAt, changeTime);
        } else if (effect.BuffUuid && isInstanceRenewal(effect)) {
          const renewed = liveBuffs.observe('', effect.BuffUuid, receivedAt, changeTime, undefined, undefined, true, true);
          if (renewed) notifyLive(renewed);
          const id = timedBuffTracker.idForInstance(effect.BuffUuid);
          if (id && (symphonyIds.has(id) || id === phantomArrowStackId)) {
            timedBuffTracker.update({
              id, receivedAt, startTime : NaN, changeTime,
              instance : effect.BuffUuid, type : effect.Type, isAdd : false, isRefresh : true,
              duration : undefined, layer : undefined, count : undefined,
            });
          }
        }
      }
      processBuffInfos.call(this, {...delta, BuffEffect : {...delta.BuffEffect, BuffEffects : [effect]}}, targetUuid);
    }
  };
  buffRemovalHookInstalled = true;
}

function syncToMeDeltaInfoHook(payloadBuffer) {
  //
}

function syncNearDeltaInfoHook(payloadBuffer) {
  //
}

function serverChangeHook() {
  const ts = Date.now();
  const e = {
    'TimestampMs' : ts,
    'SequenceNumber' : 0,
    'EventType' : 'MeterEvent',
    'Data' : 'endCurrentEncounter',
  };
  pushEvent(e);

  for (const fn of Object.values(shimEventHooks.combatEnd)) fn('Server changed');
  liveBuffs.clear();
  timedBuffTracker.clear();
  for (const i in shimEventHooks.serverChangeEvent) {
    const fn = shimEventHooks.serverChangeEvent[i];
    if (fn) fn();
  }

  db.entityPositions = {};
  db.buffs = {};
}

const pendingEvents = [];
function pushEvent(e) {
  if (meter.getEventReadable()) {
    meter.getEventReadable().push(JSON.stringify(e));
  } else {
    pendingEvents.push(e);
  }
}

async function packetFilterInternal(pkt, whitelistExe = 'leishenSdk.exe') {
  await updateIpToProcMap();
  const map = getIpToProcMap();

  const srcaddr = pkt.info.srcaddr;
  const dstaddr = pkt.info.dstaddr;
  if (map[srcaddr] == whitelistExe) {
    return true;
  }
  if (map[dstaddr] == whitelistExe) {
    return true;
  }
  return false;
}

function packetFilter(pkt) {
  const packetFilterExe = app.commandLine.getSwitchValue('packetFilterExe');
  if (!packetFilterExe) return true;

  return packetFilterInternal(pkt, packetFilterExe);
}

function timeSyncEvent(data) {
  if (data.ServerMilliseconds && data.ClientMilliseconds) {
    timesyncAddTimestamp(data.ServerMilliseconds, data.ClientMilliseconds);
  }
}

function newEntityAttribute(ts, entityUuid, attrName, value) {
  const isMe = currentUserUuid.shiftRight(16).toString() == entityUuid.toString();
  entityUuid = entityUuid.toString();

  if (attrName == 'Pos' || attrName == 'selfPos') {
    if (attrName == 'selfPos') {
      entityUuid = 'Me';
    }
    db.entityPositions[entityUuid.toString()] = value;
    const x = value.X.toFixed(2);
    const y = value.Y.toFixed(2);
    const z = value.Z.toFixed(2);

    sendMechHelperPositions(db.entityPositions);
    return;
  } else if (attrName == 'name') {
    if (db.entities[entityUuid] == undefined) {
      db.entities[entityUuid] = {};
    }
    db.entities[entityUuid].name = value;
  }

  if (isMe) {
    updateStat(attrName, value);
  }
}

export const shimEventHooks: {[key: string]: {[key: string]: (...args: any[]) => void}} = {
  serverChangeEvent : {},
  timedBuffEvent : {},
  liveBuffEvent : {},
  combatHit : {},
  combatEnd : {},
};

export const srserverShim = {
  syncToMeDeltaInfoHook : syncToMeDeltaInfoHook,
  syncNearDeltaInfoHook : syncNearDeltaInfoHook,
  currentUserUuidHook : currentUserUuidHook,
  newDamageEvent : newDamageEvent,
  newBuffEvent : newBuffEvent,
  deadEvent : deadEvent,
  serverChangeHook : serverChangeHook,
  packetFilter : packetFilter,
  newEntityAttribute : newEntityAttribute,
  timeSyncEvent : timeSyncEvent,
  // The decoder's fixed allowlist would discard unknown IDs before discovery.
  getBuffWhitelist : cooldownWinMode ? undefined : getBuffWhitelist,
};
