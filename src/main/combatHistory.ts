import fs from 'node:fs';
import {createCombatLog, isRecord, type RecordView, type TrackedBuff} from './combatLog';
import {liveBuffs} from './games/sr/liveBuffs';
import {shimEventHooks, timedBuffTracker} from './games/sr/srserverShim';
import {perfectHarmonyActiveId, perfectHarmonyWaitingId, timedBuffIds} from './games/sr/timedBuffs';

const limit = 30;

export function createCombatHistory(file:string, selected:()=>TrackedBuff[],
                                    auto:()=>boolean, setAuto:(enabled:boolean)=>void) {
  let history:RecordView[] = [];
  let warning = '';
  let writable = true;
  try {
    if (fs.existsSync(file)) {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (!Array.isArray(data) || !data.every(isRecord)) throw Error('Invalid combat history');
      history = data.slice(0,limit);
    }
  } catch {
    writable = false;
    warning = 'Cannot read combatHistory.json. The original file is untouched. New fights stay in memory.';
  }

  const log = createCombatLog(record => {
    history.unshift(record);
    history.length = Math.min(limit,history.length);
    if (!writable) return;
    try {
      fs.writeFileSync(file + '.tmp', JSON.stringify(history));
      fs.renameSync(file + '.tmp',file);
      warning = '';
    } catch {
      warning = 'Could not save combatHistory.json. Check folder permissions. Recent fights are in memory.';
    }
  });

  function sample(at?:number) {
    if (!log.running()) return;
    const now = at ?? Date.now();
    log.check(now);
    if (!log.running()) return;
    const ends = liveBuffs.endTimes(now);
    const {timers} = timedBuffTracker.snapshot();
    // The waiting tile also shows active Harmony. Only the active ID contributes uptime.
    for (const id of timedBuffIds) {
      const timer = timers[id === perfectHarmonyWaitingId ? perfectHarmonyActiveId : id];
      ends.set(id, timer?.hasUntimedEffect ? Infinity : timer?.endTime ?? 0);
    }
    log.observe(now,ends);
  }
  function end(reason:string) {
    const now = Date.now();
    log.check(now);
    log.finish(now,reason);
  }
  shimEventHooks.combatHit.history = () => {
    if (!auto()) return;
    const now = Date.now();
    if (log.hit(now,selected)) sample(now);
  };
  shimEventHooks.combatEnd.history = end;
  shimEventHooks.timedBuffEvent.history = sample;
  shimEventHooks.liveBuffEvent.history = () => sample();
  setInterval(() => log.check(Date.now()),500).unref();

  function action(command:string, key?:number) {
    const now = Date.now();
    log.check(now);
    switch (command) {
      case 'start':
        if (!log.running()) {
          log.start(now,selected(),true);
          sample(now);
        }
        break;
      case 'finish': end('Stopped'); break;
      case 'autoOn':
      case 'autoOff':
        if (!log.running()) setAuto(command === 'autoOn');
        break;
      case 'view': break;
      default: return;
    }
    const records = history.map(({start,duration,manual,reason})=>({start,duration,manual,reason}));
    const previous = history.find(r=>r.start === key);
    return {auto:auto(), recording:log.running(), records, warning,
      detail:previous ?? log.snapshot(now) ?? history[0]};
  }
  return {action,end};
}
