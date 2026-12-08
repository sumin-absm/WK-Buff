import {Reader} from 'protobufjs/minimal';

import {timedBuffIds} from './timedBuffs';

function* readFields(bytes: Uint8Array) {
  const reader = Reader.create(bytes);
  while (reader.pos < reader.len) {
    const tag = reader.uint32();
    const wireType = tag & 7;
    let value: string | Uint8Array;
    if (wireType === 0) value = reader.int64().toString();
    else if (wireType === 2) value = reader.bytes();
    else {
      reader.skipType(wireType);
      continue;
    }
    yield {number : tag >>> 3, value};
  }
}

function messages(bytes: Uint8Array, fieldNumber: number) {
  const result: Uint8Array[] = [];
  for (const field of readFields(bytes)) {
    if (field.number === fieldNumber && typeof field.value !== 'string') result.push(field.value);
  }
  return result;
}

function envelope(bytes: Uint8Array) {
  let instance: string | undefined;
  let host: string | undefined;
  let triggerTime = 0;
  const logic: {type: string; payload?: Uint8Array}[] = [];
  for (const {number, value} of readFields(bytes)) {
    if (typeof value === 'string') {
      if (number === 2) instance = value;
      if (number === 3) host = value;
      if (number === 4) triggerTime = Number(value);
    } else if (number === 5) {
      let type: string | undefined;
      let payload: Uint8Array | undefined;
      for (const field of readFields(value)) {
        if (field.number === 1 && typeof field.value === 'string') type = field.value;
        if (field.number === 2 && typeof field.value !== 'string') payload = field.value;
      }
      if (type) logic.push({type, payload});
    }
  }
  return {instance, host, triggerTime, logic};
}

type BuffRecord = {
  BuffUuid: number;
  BaseId: number;
  TargetId: string;
  CreateTime?: number;
  ChangeCreateTime?: number;
  FireUuid?: number;
  Layer?: number;
  Duration?: number;
  Count?: number;
  Level?: number;
};
type DecodedBuffEffect = {
  BuffUuid?: string;
  HostUuid?: string;
  TriggerTime?: number;
  HasLogicEffect?: boolean;
  BuffEffectAddBuffs?: BuffRecord[];
  BuffEffectBuffChanges?: BuffRecord[];
};
type DecodedDelta = {Uuid?: number; BuffEffect?: {Uuid?: number; BuffEffects: DecodedBuffEffect[]}};

function groupRecords(records: BuffRecord[]) {
  const indexed = new Map<string, BuffRecord[]>();
  for (const record of records) {
    const id = String(record.BuffUuid);
    const group = indexed.get(id) ?? [];
    group.push(record);
    indexed.set(id, group);
  }
  return indexed;
}

function readUncachedChange(instance: string, owner: string | number, payload?: Uint8Array): BuffRecord {
  const record: BuffRecord = {
    BuffUuid : Number(instance), BaseId : 0, TargetId : String(BigInt(owner) >> 16n), FireUuid : 0,
  };
  if (!payload) return record;
  for (const {number, value} of readFields(payload)) {
    if (typeof value !== 'string') continue;
    if (number === 1) record.Layer = Number(value);
    if (number === 2) record.Duration = Number(value);
    if (number === 3) record.ChangeCreateTime = Number(value);
  }
  return record;
}

function readBuffAdd(payload: Uint8Array, owner: string | number): BuffRecord {
  const record: BuffRecord = {BuffUuid : 0, BaseId : 0, TargetId : String(BigInt(owner) >> 16n), FireUuid : 0};
  for (const {number, value} of readFields(payload)) {
    if (typeof value !== 'string') continue;
    const n = Number(value);
    if (number === 1) record.BuffUuid = n;
    if (number === 2) record.BaseId = n;
    if (number === 3) record.Level = n;
    if (number === 6) record.CreateTime = n;
    if (number === 7) record.FireUuid = n;
    if (number === 8) record.Layer = n;
    if (number === 10) record.Count = n;
    if (number === 11) record.Duration = n;
  }
  return record;
}

function restoreDelta(delta: DecodedDelta | undefined, effects: Uint8Array[], fallbackUuid?: number) {
  const buffEffect = delta?.BuffEffect;
  if (!buffEffect || !effects.length || buffEffect.BuffEffects.length !== effects.length) return;
  const decoded = buffEffect.BuffEffects;

  // The native wrapper accumulates both record arrays across the whole delta.
  // The first decoded effect owns those arrays and therefore contains all records.
  const adds = groupRecords(decoded[0].BuffEffectAddBuffs ?? []);
  const changes = groupRecords(decoded[0].BuffEffectBuffChanges ?? []);
  const targetUuid = delta?.Uuid || buffEffect.Uuid || fallbackUuid;

  buffEffect.BuffEffects = effects.map((bytes, index) => {
    const {instance, host, triggerTime, logic} = envelope(bytes);
    const owner = host && host !== '0' ? host : targetUuid;
    const added: BuffRecord[] = [];
    const changed: BuffRecord[] = [];
    for (const {type, payload} of logic) {
      if (type === '18' && payload) {
        const raw = readBuffAdd(payload, owner ?? 0);
        const candidates = adds.get(String(raw.BuffUuid)) ?? [];
        const match = candidates.findIndex(record => record.BaseId === raw.BaseId);
        const record = match >= 0 ? candidates.splice(match, 1)[0] : undefined;
        if (owner && timedBuffIds.includes(String(raw.BaseId))) {
          // Changes and removals address the effect UUID, even when BuffInfo
          // omits its own UUID or carries a different one.
          added.push({...(record ?? raw), BuffUuid : Number(instance) || raw.BuffUuid});
        } else if (record) {
          added.push(record);
        }
      } else if (type === '19' && instance) {
        const raw = readUncachedChange(instance, owner ?? 0, payload);
        const candidates = changes.get(instance) ?? [];
        const index = candidates.findIndex(record => (record.ChangeCreateTime ?? 0) === (raw.ChangeCreateTime ?? 0) &&
            (record.Duration ?? 0) === (raw.Duration ?? 0) && (record.Layer ?? 0) === (raw.Layer ?? 0));
        if (index >= 0) changed.push(candidates.splice(index, 1)[0]);
        // The native cache can omit this record even though the overlay knows its UUID.
        else if (owner) changed.push(raw);
      }
    }
    for (const record of [...added, ...changed]) {
      if (targetUuid && record.TargetId === '0') record.TargetId = String(BigInt(targetUuid) >> 16n);
      if ((!record.BaseId || timedBuffIds.includes(String(record.BaseId))) &&
          triggerTime > Math.max(record.CreateTime ?? 0, record.ChangeCreateTime ?? 0)) {
        record.ChangeCreateTime = triggerTime;
      }
    }
    return {
      ...decoded[index], BuffUuid : instance, HostUuid : host, TriggerTime : triggerTime,
      HasLogicEffect : logic.length > 0, BuffEffectAddBuffs : added,
      BuffEffectBuffChanges : changed,
    };
  });
}

function buffEffects(delta: Uint8Array) {
  // AoiSyncDelta.BuffEffect = 10, BuffEffectSync.BuffEffects = 2.
  return messages(delta, 10).flatMap(bytes => messages(bytes, 2));
}

type Proto = {
  syncToMeDeltaInfo(payload: number[]): string;
  syncNearDeltaInfo(payload: number[]): string;
};

const wrappedDecoders = new WeakSet<Proto>();
export function installBuffPacketOrderFix(proto: Proto) {
  if (wrappedDecoders.has(proto)) return;
  wrappedDecoders.add(proto);
  for (const method of ['syncToMeDeltaInfo', 'syncNearDeltaInfo'] as const) {
    const decode = proto[method];
    proto[method] = function(payload) {
      const json = decode.call(this, payload);
      if (!json.includes('"BuffEffects"')) return json;
      try {
        const messagesAtRoot = messages(Uint8Array.from(payload), 1);
        const decoded = JSON.parse(json);
        if (method === 'syncToMeDeltaInfo') {
          const toMe = messagesAtRoot[0];
          const delta = toMe && messages(toMe, 1)[0];
          if (!delta) return json;
          const parent = decoded.DeltaInfo;
          restoreDelta(parent?.BaseDelta, buffEffects(delta), parent?.Uuid);
        } else {
          messagesAtRoot.forEach((delta, index) => restoreDelta(decoded.DeltaInfos?.[index], buffEffects(delta)));
        }
        return JSON.stringify(decoded);
      } catch {
        return json;
      }
    };
  }
}
