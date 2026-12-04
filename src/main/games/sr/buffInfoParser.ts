// no longer used with the new updated proto
/*
import Long from 'long';
import path from 'node:path';
import Piscina from 'piscina';

const piscina = new Piscina({
  // TODO: fix this workaround
  filename : path.resolve(__dirname, '../../worker/buffInfoParserWorker.js'),
  minThreads : 3,
  maxThreads : 3,
});

const TrackingBuffs = {};

export async function buffInfoParser(buf, newBuffEvent, debugPrintPrefix = '') {
  const patterns = [
    [
      {'name' : 'BuffInfo_First', 'typeByte' : 0x12},
      {'name' : 'BuffUuid', 'typeByte' : 0x08},
      {'name' : 'BaseId', 'typeByte' : 0x10},
      {'name' : 'Level', 'typeByte' : 0x18},
      {'name' : 'TableUuid', 'typeByte' : 0x28},
      {'name' : 'CreateTime', 'typeByte' : 0x30},
      {'name' : 'FireUuid', 'typeByte' : 0x38},
      {'name' : 'Layer', 'typeByte' : 0x40},
      {'name' : 'Count', 'typeByte' : 0x50},
      {'name' : 'Duration', 'typeByte' : 0x58},
    ],
    // [
    //   {'name' : 'BuffInfo_First', 'typeByte' : 0x12},
    //   {'name' : 'BuffUuid', 'typeByte' : 0x08},
    //   {'name' : 'BaseId', 'typeByte' : 0x10},
    //   {'name' : 'Level', 'typeByte' : 0x18},
    //   {'name' : 'TableUuid', 'typeByte' : 0x28},
    //   {'name' : 'CreateTime', 'typeByte' : 0x30},
    //   {'name' : 'FireUuid', 'typeByte' : 0x38},
    //   {'name' : 'Layer', 'typeByte' : 0x40},
    //   {'name' : 'Count', 'typeByte' : 0x50},
    //   // instead of Duration it's an unknown value
    //   {'name' : 'unk', 'typeByte' : 0x62},
    // ],
    [
      {'name' : 'BuffInfo_Refresh1', 'typeByte' : 0x12},
      {'name' : 'unk1', 'typeByte' : 0x08},
      {'name' : 'BuffUuid', 'typeByte' : 0x10},
      {'name' : 'FireUuid', 'typeByte' : 0x18},
      {'name' : 'RefreshCreateTime', 'typeByte' : 0x20},
      {'name' : 'unk2', 'typeByte' : 0x2a},
      {'name' : 'unk3', 'typeByte' : 0x08},
      {'name' : 'unk4', 'typeByte' : 0x12},
      {'name' : 'Layer', 'typeByte' : 0x08},
      {'name' : 'Duration', 'typeByte' : 0x10},
    ],
    [
      {'name' : 'BuffInfo_Refresh2', 'typeByte' : 0x12},
      {'name' : 'unk1', 'typeByte' : 0x08},
      {'name' : 'BuffUuid', 'typeByte' : 0x10},
      {'name' : 'FireUuid', 'typeByte' : 0x18},
      {'name' : 'RefreshCreateTime', 'typeByte' : 0x85},
      {'name' : 'unk2', 'typeByte' : 0x20},
      {'name' : 'unk3', 'typeByte' : 0x2a},
      {'name' : 'unk3', 'typeByte' : 0x08},

      {'name' : 'unk4', 'typeByte' : 0x12},
      {'name' : 'Layer', 'typeByte' : 0x08},
      {'name' : 'Duration', 'typeByte' : 0x10},
    ],
  ];

  const now = Date.now();
  const promises = [];
  for (const p of patterns) {
    const promise = parseSinglePattern(buf, p, (result) => {
      let buffUuid, fireUuid, baseId, stack, count, duration, createTime, refreshCreateTime, level;
      for (const i in result.values) {
        const name = result.pattern[i].name;
        if (name == 'BuffUuid') buffUuid = result.values[i];
        if (name == 'BuffUuid') {
          buffUuid = result.values[i];
          if (TrackingBuffs[buffUuid] && TrackingBuffs[buffUuid].baseId) {
            baseId = TrackingBuffs[buffUuid].baseId;
          }
        }

        if (name == 'FireUuid') fireUuid = result.values[i];
        if (name == 'BaseId') baseId = result.values[i];
        if (name == 'Layer') stack = result.values[i];
        if (name == 'Count') count = result.values[i];
        if (name == 'Duration') duration = result.values[i];
        if (name == 'CreateTime') createTime = result.values[i];
        if (name == 'RefreshCreateTime') refreshCreateTime = result.values[i];
        if (name == 'Level') level = result.values[i];
      }

      if (baseId == undefined) {
        baseId = 0;
      }

      if (typeof (fireUuid) == 'number') {
        fireUuid = Long.fromNumber(fireUuid);
      }

      // recreate object because it loses the function when coming from piscina worker thread
      if (fireUuid) {
        fireUuid = new Long(fireUuid.low, fireUuid.high, fireUuid.unsigned)
      }

      if (!createTime && buffUuid && TrackingBuffs[buffUuid]) {
        createTime = TrackingBuffs[buffUuid].createTime;
      }
      if (createTime && createTime.low && createTime.high) {
        createTime = new Long(createTime.low, createTime.high, createTime.unsigned);
        createTime = createTime.toNumber();
      }

      if (refreshCreateTime && refreshCreateTime.low && refreshCreateTime.high) {
        refreshCreateTime =
            new Long(refreshCreateTime.low, refreshCreateTime.high, refreshCreateTime.unsigned);
        refreshCreateTime = refreshCreateTime.toNumber();
      }

      if (result.pattern[0].name == 'BuffInfo_First') {
        TrackingBuffs[buffUuid] = {
          'baseId' : baseId,
          'localTimestamp' : now,
          'createTime' : createTime,
          'fireUuid' : fireUuid,
        };
      }

      const characterId = undefined;
      const extraData = {
        'buffUuid' : buffUuid,
        'patternName' : result.pattern[0].name,
        'count' : count,
        'level' : level,
        'localTimestamp' : now,
        'createTime' : createTime,
        'refreshCreateTime' : refreshCreateTime,
        'fireUuid' : fireUuid,
      };

      if (debugPrintPrefix != '') {
        let prefix = result.pattern[0].name == 'BuffInfo_First' ? '++++++++' : '   ^^   ';
        prefix += ('            ' + fireUuid).slice(-12);
        prefix = debugPrintPrefix + prefix;
        console.log(`${prefix}  ${('    ' + buffUuid.toString()).slice(-4)} ${
            ('            ' + baseId.toString()).slice(-12)} (${('  ' + stack).slice(-2)}) -- ${
            ('     ' + duration).slice(-5)}`);
      }

      if (newBuffEvent) {
        newBuffEvent(now, characterId, baseId, stack, createTime, duration, extraData);
      }
    });
    promises.push(promise);
  }
  await Promise.all(promises);
}

function maskTypeByte(b) {
  return (b & 0xf8);
}

async function parseSinglePattern(buf, pattern, callback) {
  const startByte = pattern[0].typeByte;
  const positions = [];
  for (let i = 0; i < buf.length - pattern.length * 2; i++) {
    if (maskTypeByte(startByte) == maskTypeByte(buf[i])) {
      positions.push(i);
    }
  }

  const pendingResults = [];
  for (const i of positions) {
    pendingResults.push(
        piscina.run({buf : buf, pos : i, pattern : pattern}, {name : 'matchSinglePass'}));
  }

  const results = await Promise.all(pendingResults);
  for (const result of results) {
    if (result) {
      callback(result);
    }
  }
}
*/
