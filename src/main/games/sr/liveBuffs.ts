import type {TimedBuff} from './timedBuffs';

export function createLiveBuffs() {
  type Entry = TimedBuff & {id: string; seen: number; stamp: number};
  const live = new Map<string, Entry>();
  const recent = new Map<string, Entry>();
  const valid = (e: Entry, now: number) => e.hasUntimedEffect || e.endTime > now;

  function record(e: Entry) {
    recent.delete(e.id);
    recent.set(e.id, e);
    if (recent.size > 200) recent.delete(recent.keys().next().value);
  }
  function observe(id: string, uuid: unknown, now: number, stamp: number, duration: unknown,
                   layer: unknown, change: boolean, renew = false) {
    const key = uuid && String(uuid) !== '0' ? String(uuid) : 'id:' + id;
    const prev = live.get(key);
    if (change && prev) id = prev.id;
    if (!/^[1-9]\d{0,9}$/.test(id) || (change && !prev && !Number(duration))) return;
    const at = Number.isFinite(stamp) && Math.abs(now - stamp) < 60000 ? stamp : now;
    if (prev && prev.stamp > at) return;
    const ms = Number(duration) > 0 ? Number(duration) : change ? prev?.duration ?? 0 : 0;
    const start = change && prev && !renew && !(Number(duration) > 0) ? prev.startTime : at;
    const e: Entry = {id, instance:key, startTime:start, endTime:ms ? start + ms : 0, duration:ms,
      estimated:false, hasUntimedEffect:!ms, seen:now, stamp:at,
      stacks:Number(layer) >= 0 ? Number(layer) : prev?.stacks ?? 1};
    live.delete(key);
    live.set(key, e);
    if (live.size > 512) live.delete(live.keys().next().value);
    record(e);
    return id;
  }
  function remove(uuid: unknown, stamp: number) {
    const e = live.get(String(uuid));
    if (!e || (stamp > 0 && stamp < e.stamp)) return;
    live.delete(String(uuid));
    return e.id;
  }
  function current(now: number) {
    const active = new Map<string, Entry>();
    for (const e of live.values()) {
      if (valid(e, now)) active.set(e.id, e);
      else if (now > e.endTime + 60000) live.delete(e.instance);
    }
    return active;
  }
  // Uptime covers the union of all instances, including overlapping applications.
  function endTimes(now:number) {
    const ends = new Map<string,number>();
    for (const e of live.values()) {
      if (valid(e,now)) ends.set(e.id,Math.max(ends.get(e.id) ?? 0, e.hasUntimedEffect ? Infinity : e.endTime));
    }
    return ends;
  }
  function list(now: number) {
    const active = current(now);
    return Array.from(recent.values()).reverse().map(e => {
      const a = active.get(e.id);
      return {id:e.id, stacks:(a ?? e).stacks, remaining:a ? (a.hasUntimedEffect ? -1 : a.endTime - now) : 0};
    });
  }
  return {observe, remove, current, endTimes, list, clear() {live.clear(); recent.clear();}};
}
export const liveBuffs = createLiveBuffs();

