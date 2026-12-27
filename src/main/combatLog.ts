export type TrackedBuff = {id:string; name:string};
type Interval = [number,number];
type Row = TrackedBuff & {spans:Interval[]};
type Fight = {start:number; lastHit:number; manual:boolean; rows:Row[]};
export type RecordView = {start:number; duration:number; reason:string; rows:Row[]; manual:boolean};
export const idleMs = 10000;

// Times in a row are relative to the beginning of the fight. A refresh extends
// the open span, while time spent without the buff starts a separate span.
export function createCombatLog(save:(record:RecordView) => void) {
  let fight:Fight | undefined;
  function start(now:number, buffs:TrackedBuff[], manual:boolean) {
    if (fight) return;
    fight = {start:now,lastHit:now,manual,rows:buffs.map(({id,name})=>({id,name,spans:[]}))};
  }
  function snapshot(now:number, reason='Recording'):RecordView | undefined {
    if (!fight) return;
    const duration = Math.max(0, now - fight.start);
    return {start:fight.start, duration, manual:fight.manual, reason,
      rows:fight.rows.map(({id,name,spans})=>({id,name,
        spans:spans.filter(([a,b])=>a < duration && a < b)
          .map(([a,b]):Interval=>[a, Math.min(b,duration)])}))};
  }
  function finish(now:number, reason:string) {
    const record = snapshot(now,reason);
    fight = undefined;
    if (record && record.duration > 0) save(record);
  }
  function check(now:number) {
    if (fight && !fight.manual && now - fight.lastHit >= idleMs)
      finish(fight.lastHit === fight.start ? fight.start + 1000 : fight.lastHit,'Idle');
  }
  function hit(now:number, buffs:()=>TrackedBuff[]) {
    check(now);
    const started = !fight;
    if (started) start(now,buffs(),false);
    if (fight) fight.lastHit = Math.max(fight.lastHit,now);
    return started;
  }
  function observe(now:number, ends:Map<string,number>) {
    if (!fight) return;
    const t = Math.max(0,now-fight.start);
    for (const {id,spans} of fight.rows) {
      const end = (ends.get(id) ?? 0)-fight.start;
      const last = spans.at(-1);
      if (last && last[0] > t) continue;
      if (last && last[1] >= t) {
        last[1] = Math.max(t,end);
        if (last[1] === last[0]) spans.pop();
      } else if (end > t) spans.push([t,end]);
    }
  }
  return {start, hit, check, finish, snapshot, observe, running:()=>!!fight};
}

export function isRecord(value:any): value is RecordView {
  if (!value || !Number.isSafeInteger(value.start) || value.start <= 0 ||
      !Number.isSafeInteger(value.duration) || value.duration <= 0 ||
      typeof value.manual !== 'boolean' || typeof value.reason !== 'string' ||
      !Array.isArray(value.rows) || value.rows.length > 64) return false;
  return value.rows.every(row => {
    if (!row || typeof row.id !== 'string' || !/^\d+$/.test(row.id) ||
        typeof row.name !== 'string' || !Array.isArray(row.spans)) return false;
    let previous = 0;
    for (const span of row.spans) {
      if (!Array.isArray(span) || span.length !== 2 || !span.every(Number.isSafeInteger) ||
          span[0] < previous || span[0] >= span[1] || span[1] > value.duration) return false;
      previous = span[1];
    }
    return true;
  });
}

export function uptime(row:Row, duration:number) {
  const active = row.spans.reduce((sum,[a,b])=>sum + b - a,0);
  return {active, percent:duration ? (active * 100 / duration).toFixed(1) : '0.0'};
}
