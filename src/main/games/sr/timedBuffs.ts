export const vigorBuffId = '2205391';
export const vigorCooldownId = '2205392';
const statSymphonyStackBuffId = '3006102';
export const statSymphonyBuffs = [
  {id : statSymphonyStackBuffId, label : 'Basic Attack'},
  {id : '3006103', label : 'Special Attack'},
  {id : '3006104', label : 'Mastery Skill'},
  {id : '3006105', label : 'Ultimate'},
];
export const perfectHarmonyWaitingId = '3006191';
export const perfectHarmonyActiveId = '3006192';
export const perfectHarmonyBuffIds = [perfectHarmonyWaitingId, perfectHarmonyActiveId];
export const phantomArrowStackId = '3002411';
export const phantomArrowCooldownId = '3002412';
export const phantomArrowResetId = '3002413';
const phantomArrowIds = [phantomArrowStackId, phantomArrowCooldownId, phantomArrowResetId];
const phantomArrowResetDuration = 60_000;
export const timedBuffIds = [
  vigorBuffId, vigorCooldownId, ...statSymphonyBuffs.map(buff => buff.id), ...perfectHarmonyBuffIds,
  ...phantomArrowIds,
];

export type TimedBuff = {
  instance: string | undefined;
  startTime: number;
  duration: number;
  endTime: number;
  estimated: boolean;
  hasUntimedEffect?: boolean;
  stacks?: number;
};
export type TimedBuffs = Record<string, TimedBuff>;
export type TimedBuffSnapshot = {timers: TimedBuffs; statSymphonyStacks?: number};

type BuffEvent = {
  id: string;
  receivedAt: number;
  startTime: number;
  changeTime?: number;
  duration: unknown;
  instance: unknown;
  type: unknown;
  isAdd: boolean;
  isRefresh?: boolean;
  layer: unknown;
  count: unknown;
};

const removeEvents = new Set(['2', '28', 'BuffEventRemove', 'BuffEventRemoveByTarget']);
const removeLayerEvents = new Set(['6', 'BuffEventRemoveLayer']);

export function isBuffRemoval(type: unknown) {
  return removeEvents.has(String(type));
}

function readInstance(value: unknown) {
  const id = String(value ?? '');
  return /^-?\d+$/.test(id) && id !== '0' ? id : undefined;
}

type BuffInstance = TimedBuff & {packetTime: number};
type StatSymphonyStack = {instance: string | undefined; count: number; packetTime: number};

function isRecentTimestamp(timestamp: number, receivedAt: number) {
  return timestamp > 0 && Math.abs(timestamp - receivedAt) <= 86_400_000;
}

export function createTimedBuffTracker(onChange: () => void) {
  let timers: Record<string, TimedBuff & {packetTime?: number}> = {};
  const overlapping = new Map<string, Map<string | undefined, BuffInstance>>();
  let statSymphonyStack: StatSymphonyStack | undefined;
  let phantomArrowProcTime = 0;

  function updateStatSymphonyStack(event: BuffEvent, instance: string | undefined) {
    if (event.id !== statSymphonyStackBuffId) return false;
    const hasTimer = Number(event.duration) > 0;
    const sameInstance = statSymphonyStack && statSymphonyStack.instance === instance &&
        (instance !== undefined || !hasTimer);
    // The untimed stack record shares a base ID with the timed Basic Attack buff.
    const startsStack = event.isAdd && !hasTimer &&
        !overlapping.get(event.id)?.has(instance);
    if (!sameInstance && !startsStack) return false;

    const removing = isBuffRemoval(event.type);
    const count = removing ? 0 : Number(event.layer ?? event.count);
    if (!Number.isInteger(count) || count < 0) return true;

    const timestamp = event.changeTime || (event.isAdd ? event.startTime : 0);
    const packetTime = isRecentTimestamp(timestamp, event.receivedAt) ? timestamp : event.receivedAt;
    if (statSymphonyStack && packetTime < statSymphonyStack.packetTime) return true;

    statSymphonyStack = {instance, count, packetTime};
    onChange();
    return true;
  }

  function latest(instances?: Map<string | undefined, BuffInstance>) {
    let result: BuffInstance | undefined;
    for (const timer of instances?.values() ?? []) {
      if (!result || timer.endTime > result.endTime) result = timer;
    }
    return result;
  }

  function removeOverlapping(id: string, instance?: string) {
    const instances = overlapping.get(id);
    if (!instances) return;
    let changed = false;
    for (const [key, timer] of instances) {
      if (timer.endTime && (instance === undefined || key === instance)) {
        instances.set(key, {...timer, endTime : 0});
        changed = true;
      }
    }
    if (changed) onChange();
  }

  function remove(id: string, instance: string | undefined, packetTime?: number) {
    const timer = timers[id];
    if (!timer?.endTime || timer.estimated || (instance && timer.instance && instance !== timer.instance)) return;
    if (packetTime !== undefined && (timer.packetTime ?? 0) > packetTime) return;
    timers[id] = {...timer, endTime : 0, packetTime : packetTime ?? timer.packetTime};
    onChange();
  }

  function removeInstance(value: unknown, receivedAt: number, changeTime?: number) {
    const instance = readInstance(value);
    if (!instance) return;
    if (statSymphonyStack?.instance === instance) {
      updateStatSymphonyStack({
        id : statSymphonyStackBuffId, instance, receivedAt, changeTime, startTime : 0,
        type : 'BuffEventRemove', isAdd : false, layer : undefined, count : undefined, duration : undefined,
      }, instance);
      return;
    }
    for (const [id, timer] of Object.entries(timers)) {
      if (id === phantomArrowStackId || id === phantomArrowResetId) continue;
      if (timer.instance === instance) remove(id, instance);
    }
    for (const id of overlapping.keys()) removeOverlapping(id, instance);
  }

  function idForInstance(value: unknown) {
    const instance = readInstance(value);
    if (!instance) return undefined;
    if (statSymphonyStack?.instance === instance) return statSymphonyStackBuffId;
    for (const [id, instances] of overlapping) {
      if (instances.has(instance)) return id;
    }
    return Object.keys(timers).find(id => !timers[id].estimated && timers[id].instance === instance);
  }

  function updateOverlapping(event: BuffEvent, instance: string | undefined, isLayerRemoval: boolean) {
    const {id, receivedAt, isAdd, isRefresh} = event;
    if (isLayerRemoval && !isRefresh) return;
    const instances = overlapping.get(id) ?? new Map<string | undefined, BuffInstance>();
    const previous = instances.get(instance) ??
        (instance === undefined ? latest(instances) : instances.get(undefined));
    const key = instance ?? previous?.instance;
    const changeTime = isRecentTimestamp(event.changeTime ?? 0, receivedAt) ? event.changeTime : undefined;
    const packetTime = changeTime ??
        (isRecentTimestamp(event.startTime, receivedAt) ? event.startTime : 0);
    // A change record can still contain the original CreateTime instead of a refresh time.
    const refreshOnArrival = isRefresh &&
        (!packetTime || (previous && packetTime <= previous.packetTime &&
          (!changeTime || changeTime === previous.packetTime)));
    if (previous && !refreshOnArrival && packetTime > 0 && packetTime < previous.packetTime) return;
    const isNewApplication = !previous || packetTime > previous.packetTime ||
        (isAdd && !packetTime && previous.endTime <= receivedAt);
    if (previous?.endTime === 0 && !isNewApplication) return;

    const start = refreshOnArrival ? receivedAt :
        (isNewApplication ? (packetTime || receivedAt) : previous.startTime);
    const packetDuration = Number(event.duration);
    const duration = Number.isFinite(packetDuration) && packetDuration > 0 ? packetDuration :
        (previous?.duration ?? (perfectHarmonyBuffIds.includes(id) ? Infinity : 5_000));
    const timer = {
      instance : key, startTime : start, duration, endTime : start + duration,
      packetTime : Math.max(packetTime, previous?.packetTime ?? 0), estimated : false,
    };

    for (const [oldKey, old] of instances) {
      if (oldKey !== key && (oldKey === undefined || (old.endTime || old.startTime + 5_000) <= receivedAt)) {
        instances.delete(oldKey);
      }
    }
    instances.set(key, timer);
    overlapping.set(id, instances);
    onChange();
  }

  function updatePhantomArrow(event: BuffEvent, instance: string | undefined, isLayerRemoval: boolean) {
    const {id, receivedAt, isAdd} = event;
    const isStack = id === phantomArrowStackId;
    const isCooldown = id === phantomArrowCooldownId;
    const stacks = isStack ? Number(event.layer ?? event.count) : undefined;
    const createTime = isRecentTimestamp(event.startTime, receivedAt) ? event.startTime : undefined;
    const packetTime = isRecentTimestamp(event.changeTime ?? 0, receivedAt) ? event.changeTime :
        (isAdd ? createTime ?? receivedAt : receivedAt);
    if (isBuffRemoval(event.type) || (isLayerRemoval && Number(event.layer ?? event.count) === 0)) {
      // Special attacks can remove the stack or reset marker while reducing cooldown.
      if (isCooldown) remove(id, instance, packetTime);
      return;
    }
    if (id === phantomArrowResetId && !isAdd) return;

    const previous = timers[id];
    const sameInstance = previous && (!instance || !previous.instance || instance === previous.instance);
    if ((previous?.packetTime ?? 0) > packetTime || (sameInstance && previous.endTime === 0 && !isAdd)) return;

    const keepsCooldownStart = sameInstance && (!isAdd || (!createTime && previous.endTime > receivedAt));
    const cooldownStart = keepsCooldownStart ? previous.startTime : (createTime ?? packetTime);
    const startTime = isCooldown ? cooldownStart :
        (id === phantomArrowResetId ? createTime ?? packetTime : packetTime);
    const previousProc = phantomArrowProcTime;
    const hasStackCount = isAdd && Number.isInteger(stacks) && stacks > 0;
    const isStackRefresh = isStack && stacks !== 0 && ['5', 'BuffEventStackLayer'].includes(String(event.type));
    if (isStack ? hasStackCount || isStackRefresh : isAdd) {
      const lastReset = Math.max(phantomArrowProcTime, timers[phantomArrowResetId]?.startTime ?? 0);
      if (startTime >= lastReset + phantomArrowResetDuration) delete timers[phantomArrowStackId];
      phantomArrowProcTime = Math.max(phantomArrowProcTime, startTime);
    }

    const packetDuration = Number(event.duration);
    const hasDuration = Number.isFinite(packetDuration) && packetDuration > 0;
    // A stack change can confirm a refresh even when its reported layer is unreliable.
    if ((isStack && !hasStackCount) || (isCooldown && !hasDuration)) {
      if (phantomArrowProcTime !== previousProc) onChange();
      return;
    }
    // Cooldown reductions change the duration measured from the original application.
    const adjusted = isCooldown && sameInstance && startTime === previous.startTime;
    const duration = isCooldown ? packetDuration : phantomArrowResetDuration;
    timers[id] = {
      instance : instance ?? (sameInstance ? previous.instance : undefined), startTime,
      duration : adjusted ? Math.max(previous.duration, duration) : duration,
      endTime : startTime + duration, estimated : false, packetTime, stacks,
    };
    onChange();
  }

  function update(event: BuffEvent) {
    const {id, receivedAt, isAdd} = event;
    if (!timedBuffIds.includes(id)) return;

    const instance = readInstance(event.instance);
    const isLayerRemoval = removeLayerEvents.has(String(event.type));
    if (phantomArrowIds.includes(id)) {
      updatePhantomArrow(event, instance, isLayerRemoval);
      return;
    }
    if (updateStatSymphonyStack(event, instance)) return;
    const canOverlap = id !== vigorBuffId && id !== vigorCooldownId;
    if (isBuffRemoval(event.type) || (isLayerRemoval && Number(event.layer ?? event.count ?? 0) <= 0)) {
      if (canOverlap) removeOverlapping(id, instance);
      else remove(id, instance);
      return;
    }
    if (canOverlap) {
      updateOverlapping(event, instance, isLayerRemoval);
      return;
    }

    const previous = timers[id];
    const sameInstance = previous && !previous.estimated &&
        (!instance || !previous.instance || instance === previous.instance);
    const startTime = isAdd ? event.startTime : (event.changeTime || event.startTime);
    const durationFromPacket = Number(event.duration);
    const hasDuration = Number.isFinite(durationFromPacket) && durationFromPacket > 0;
    if (id === vigorCooldownId && !hasDuration && !sameInstance) return;

    const hasStartTime = isRecentTimestamp(startTime, receivedAt);
    if (sameInstance && hasStartTime && startTime < previous.startTime) return;
    if (sameInstance && previous.endTime === 0 &&
        (!isAdd || (hasStartTime && startTime <= previous.startTime))) return;

    const isNew = !sameInstance || (isAdd && previous.endTime <= receivedAt &&
        (!hasStartTime || startTime > previous.startTime));
    const start = hasStartTime ? startTime : (isNew ? receivedAt : previous.startTime);
    const duration = hasDuration ? durationFromPacket :
        (sameInstance ? previous.duration : 12_000);
    timers[id] = {
      instance : instance ?? (sameInstance ? previous.instance : undefined),
      startTime : start,
      duration,
      endTime : start + duration,
      estimated : false,
    };

    if (id === vigorBuffId && isNew && isAdd && !(timers[vigorCooldownId]?.endTime > receivedAt)) {
      const duration = 30_000;
      timers[vigorCooldownId] = {
        instance, startTime : start, duration, endTime : start + duration, estimated : true,
      };
    }
    onChange();
  }

  return {
    update,
    removeInstance,
    idForInstance,
    snapshot(): TimedBuffSnapshot {
      const visible = {...timers};
      const reset = timers[phantomArrowResetId];
      // A newer proc can restart the window before the reset marker is reapplied.
      if (phantomArrowProcTime > (reset?.startTime ?? 0)) {
        visible[phantomArrowResetId] = {
          instance : reset?.instance, startTime : phantomArrowProcTime, duration : phantomArrowResetDuration,
          endTime : phantomArrowProcTime + phantomArrowResetDuration, estimated : false,
        };
      }
      for (const {id} of statSymphonyBuffs) {
        const timer = latest(overlapping.get(id));
        if (timer) visible[id] = timer;
      }
      for (const id of perfectHarmonyBuffIds) {
        let countdown: BuffInstance | undefined;
        let untimed: BuffInstance | undefined;
        for (const timer of overlapping.get(id)?.values() ?? []) {
          if (timer.endTime === Infinity) untimed = timer;
          else if (!countdown || timer.endTime > countdown.endTime) countdown = timer;
        }
        const timer = countdown ?? untimed;
        if (timer) {
          visible[id] = {...timer, hasUntimedEffect : untimed !== undefined};
        }
      }
      return {timers : visible, statSymphonyStacks : statSymphonyStack?.count};
    },
    clear({keepVigorCooldown = false} = {}) {
      // Never carry active effects into another life. A recharge is independent of uptime.
      const cooldown = timers[vigorCooldownId];
      timers = keepVigorCooldown && cooldown ? {[vigorCooldownId]:cooldown} : {};
      overlapping.clear();
      statSymphonyStack = undefined;
      phantomArrowProcTime = 0;
      onChange();
    },
  };
}
