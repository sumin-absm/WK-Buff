const regex_yourdamage: RegExp =
    /(?<skill>.+?)\s+(?<critical>(critically hit)|(hit))\s+(?<target>.+?)\s+for\s+(?<damage>\d+(,\d+)*)\s+damage(((, draining| and drained)\s+((?<HPDrain>\d+(,\d+)*)\s+HP)?(\s+and\s+)?((?<FocusDrain>\d+)\s+Focus)?))?(,\s+removing\s+(?<skillremove>.+?))?\./g;
const regex_incomingdamage1: RegExp =
    /(?<target>.+?)?( received|Received) (?<damage>\d+(,\d+)*) ((?<critical>Critical) )?[Dd]amage((,)?( and)? (?<HPDrain>\d+(,\d+)*) HP drain)?((,)?( and)? (?<FocusDrain>\d+) Focus drain)?((,)?( and)? (?<debuff>.+?))? from ((?<actor>.+?)&apos;s )?(?<skill>.+?)((,)?( but)? resisted (?<resistdebuff>.+?)( effect)?)?\./g;
const regex_incomingdamage2: RegExp =
    /((?<target>.+?) )?(Blocked|blocked|partially blocked|countered)( (?<actor>.+)&apos;s)? (?<skill>.+?) (but received|receiving)( (?<damage>\d+(,\d+)*) damage)?(( and)? (?<HPDrain>\d+(,\d+)*) HP drain)?( and?)?( (?<debuff>.+?))?\./g;
const regex_incomingdamage3: RegExp =
    /(?<actor>.+?)&apos;s (?<skill>.+?) inflicted( (?<damage>\d+(,\d+)*) damage)?( and)?( (?<debuff>.+?))*?( to (?<target>.+?))?\./g;

const regex_evade: RegExp = /(?<target>.+?) evaded (?<skill>.+?)\./g;

const regex_debuff2: RegExp =
    /((?<actor>.+?)&apos;s )?(?<skill>.+?)( (?<critical>(critically hit)|(hit)) (?<target>.+?))? ((and )?inflicted (?<debuff>.+?))?(but (?<debuff2>.+?) was resisted)?\./g;

const regex_death: RegExp = /(?<actor>.+?) (was|were) rendered Near (death|Death) by .+\./g;

const AvailableBuffs = {
  'Decreases Defense' : 10 * 1000,
  'Bleed' : 10 * 1000,
};

function makeDeathEvent(actor: string) {
  return {
    'TimestampMs' : 0,
    'SequenceNumber' : 0,
    'EventType' : 'Dead',
    'Data' : {
      'CharacterId' : actor,
    }
  };
}

function newDamageEvent(
    ts: number, seq: number, actor: string, target: string, isMe: boolean, damage: number,
    skill: string, critical: boolean, isEvade: boolean) {
  const gameEvent: GameEvent = {
    'TimestampMs' : ts,
    'SequenceNumber' : seq,
    'EventType' : 'Damage',
    'Data' : {
      'CharacterId' : actor,
      'CharacterName' : actor,
      'ActorName' : actor,
      'bIsPlayer' : true,
      'bIsEnemy' : false,
      'EventInstigatorName' : isMe ? actor : '',
      'DamageReceiverName' : target,
      'Damage' : damage,
      'Heal' : '0',
      'AttackID' : '0',
      'SkillID' : skill,

      'bCriticalHit' : critical,
      'bEvade' : isEvade,
    }
  };

  return gameEvent;
}

function makeBuffEvent(target: string, buff: string, TimestampMs: number) {
  if (AvailableBuffs[buff]) {
    const gameEvent: GameEvent = {
      'TimestampMs' : TimestampMs,
      'SequenceNumber' : 0,
      'EventType' : '',
      'Data' : {},
    };

    const duration = Number(AvailableBuffs[buff]);
    gameEvent['EventType'] = 'BuffAdd';
    gameEvent['Data'] = {
      'CharacterId' : target,
      'Buff' : buff,
      'Duration' : duration,
    };

    return gameEvent;
  }
  return undefined;
}

function parseText(text: string, TimestampMs: number) {
  let actor = undefined;
  let target = undefined;
  let skill = undefined;
  let damage = undefined;
  let buff = undefined;
  let critical = false;
  let isMe = false;
  let isEvade = false;

  let matches = undefined;
  do {
    matches = [...text.matchAll(regex_yourdamage) ];
    if (matches.length > 0) {
      // your damage
      actor = 'You';
      isMe = true;
      skill = matches[0].groups.skill;
      target = matches[0].groups.target;
      critical = matches[0].groups.critical.startsWith('critically') ? true : false;
      break;
    }

    matches = [...text.matchAll(regex_debuff2) ];
    if (matches.length > 0) {
      actor = matches[0].groups.actor;
      if (!actor) {
        actor = 'You';
      }
      target = matches[0].groups.target;
      buff = matches[0].groups.debuff;
      break;
    }

    matches = [...text.matchAll(regex_incomingdamage1) ];
    if (matches.length > 0) {
      actor = matches[0].groups.actor;
      if (actor == undefined) {
        actor = 'Other Damage';
      }
      critical = matches[0].groups.critical != undefined;
      break;
    }

    matches = [...text.matchAll(regex_incomingdamage2) ];
    if (matches.length > 0) {
      actor = matches[0].groups.actor;
      break;
    }

    matches = [...text.matchAll(regex_incomingdamage3) ];
    if (matches.length > 0) {
      actor = matches[0].groups.actor;
      break;
    }

    matches = [...text.matchAll(regex_death) ];
    if (matches.length > 0) {
      actor = matches[0].groups.actor;
      return makeDeathEvent(actor);
    }

    matches = [...text.matchAll(regex_evade) ];
    if (matches.length > 0) {
      actor = 'You';
      target = matches[0].groups.target;
      skill = matches[0].groups.skill;
      isEvade = true;
      break;
    }

    return undefined;
  } while (0);

  skill = matches[0].groups.skill;
  target = matches[0].groups.target;
  if (matches[0].groups.damage) {
    damage = matches[0].groups.damage.replace(',', '');
  } else {
    damage = '0';
  }

  if (buff) {
    return makeBuffEvent(target, buff, TimestampMs);
  } else {
    return newDamageEvent(TimestampMs, 0, actor, target, isMe, damage, skill, critical, isEvade);
  }
}

function dataPreprocessSingle(RawEvent: GameEvent) {
  // debug
  // console.log(RawEvent['Text']);
  if (RawEvent.EventType != 'RawText') {
    return RawEvent;
  }

  const gameEvent = parseText(RawEvent['Data'], RawEvent['TimestampMs']);
  if (gameEvent != undefined) {
    gameEvent['SequenceNumber'] = RawEvent['SequenceNumber'];
    gameEvent['TimestampMs'] = RawEvent['TimestampMs'];
  }
  return gameEvent;
}

function dataPreprocess(data: GamepadEvent[]) {
  const outData: GameEvent[] = [];

  for (const event of data) {
    const d = dataPreprocessSingle(event);
    if (d != undefined) {
      outData.push(d);
    }
  }
  return outData;
}

function getSignature() {
  return 'bnsneo';
}

export const GameInterface = {
  'getSignature' : getSignature,
  'dataPreprocess' : dataPreprocess,
};
