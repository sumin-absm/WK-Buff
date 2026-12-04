export enum BossOnlyCalc {
  NotCalculated = 0,
  InProgress = 1,
  CalcFinishedWithBoss = 2,
  CalcFinishedWithoutBoss = 3,
}

export enum TargetType {
  Enemy = 0,
  Player = 1,
}

declare global {
  interface GameData {
    Revision?: string;
    ClassId?: {[key: string]: string};
    SkillId?: {[key: string]: string};
    Icons?: {[key: string]: string};
    BuffId?: {[key: string]: string};
    AttackIdExact?: {[key: string]: string};
    AttackIdPartial?: {[key: string]: string};
  }

  interface GameEvent {
    TimestampMs: number;
    SequenceNumber: number;
    EventType: string;
    Data: any;
  }

  interface EncounterStat {
    StartTime: number;
    EndTime: number;
    Duration: number;
    TargetId: string;
    EncounterDisplayName: string;
    TotalDamageDealt: bigint;
    TotalDps: bigint;
    EnemyList: [ string ];
    BossCalc: BossOnlyCalc;
    Data: {[key: string]: any};
  }

  interface MeterConfig {
    gameLocation?: string;
    locale?: string;
    hideNames?: boolean;
    endCombatTimeout?: number;
  }
}

export function NewEncounterStatEntry(encounterId: number) {
  return {
    'encounterId' : encounterId,
    'StartTime' : 0,
    'EndTime' : 0,
    'Duration' : 0,
    'TargetId' : '',
    'TotalDamageDealt' : 0n,
    'TotalDps' : 0n,
    'EnemyList' : [],
    'BossCalc' : BossOnlyCalc.NotCalculated,
    'Data' : {},
  };
}

export function IsDamageEventByMe(event: any) {
  const dmg = event.Data;
  return (dmg.bIsMe || (dmg.EventInstigatorName && dmg.EventInstigatorName != ''));
}

export function NewDamageEntryFromEvent(event: any, encounter: number) {
  const dmg = event.Data;

  let instigator = dmg.CharacterId;
  if (instigator == '') {
    instigator = 'unknown_id';
    dmg.CharacterName = instigator;
  }

  const className = dmg.ClassName ? dmg.ClassName : '';
  const classId = dmg.ClassId ? dmg.ClassId : '';
  const skillName = dmg.SkillName ? dmg.SkillName : dmg.SkillID;
  const skillId = dmg.SkillID ? dmg.SkillID : skillName;
  const attackIdStr = dmg.attackIdStr ? dmg.attackIdStr : dmg.AttackID;

  const target = dmg.DamageReceiverName;

  return {
    'encounter' : encounter,
    'ts' : event.TimestampMs,
    'entityId' : instigator,
    'className' : className,
    'classId' : classId,
    'gearScore' : dmg.GearScore,
    'visibleName' : dmg.CharacterName,
    'isMe' : IsDamageEventByMe(event),
    'isPlayer' : dmg.bIsPlayer,
    'targetEntityId' : target,
    'targetVisibleName' : target,
    'targetType' : dmg.TargetType,
    'skillName' : skillName,
    'skillId' : skillId,
    'attackId' : attackIdStr,
    'damage' : BigInt(Math.floor(dmg.Damage)),
    'heal' : BigInt(Math.floor(dmg.Heal)),
    'shield' : 0n,

    'sr' : {
      'SeasonLevel' : dmg.ExtraData ? dmg.ExtraData.SeasonLevel : undefined,
      'SeasonStrength' : dmg.ExtraData ? dmg.ExtraData.SeasonStrength : undefined,
    },

    'flags' : {
      'bCriticalHit' : dmg.bCriticalHit,
      'nonCrit' : !dmg.bCriticalHit,
      'bEvade' : dmg.bEvade,

      // 'bBackHit' : dmg.bBackHit,
      // 'bWeakPointHit' : dmg.bWeakPointHit,
      // 'bDotDamage' : dmg.bDotDamage,
      // 'bInvincibleSucceeded' : dmg.bInvincibleSucceeded,
      // 'bPlayInvincibleSucceededEffect' : dmg.bPlayInvincibleSucceededEffect,
      // 'bGuardHit' : dmg.bGuardHit,
      // 'bGuardSucceeded' : dmg.bGuardSucceeded,
    }
  };
}

export function NewPlayerStatFromDamageEntry(entry: any) {
  const out = {
    'entityId' : entry.entityId,
    'isMe' : entry.isMe,
    'className' : entry.className,
    'classId' : entry.classId,
    'gearScore' : entry.gearScore,
    'visibleName' : entry.visibleName,
    'dmgTaken' : 0n,
    'damage' : 0n,
    'heal' : 0n,
    'shiled' : 0n,
    'hitCount' : 0,  // used for calculate crit rate quickly
    'hitWithFlag' : {},
  };

  for (const [key, ] of Object.entries(entry.flags)) {
    out.hitWithFlag[key] = {
      'count' : 0,
    };
  }
  return out;
}
