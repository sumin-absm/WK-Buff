import test from 'node:test';
import assert from 'node:assert/strict';
import {createCombatLog, uptime, isRecord} from '../src/main/combatLog.ts';
import {createTimedBuffTracker} from '../src/main/games/sr/timedBuffs.ts';
import {createLiveBuffs} from '../src/main/games/sr/liveBuffs.ts';

const buffs = () => [{id:'1', name:'Basic Attack'}];
function replay() {
  const saved = [];
  const log = createCombatLog(record => saved.push(record));
  const event = (time, end) => log.observe(time, new Map(end ? [['1',end]] : []));
  return {saved,log,event};
}

test('pre-existing buff, overlapping renewal, gap, early removal, no double counting', () => {
  const {saved,log,event} = replay();
  log.start(1000,buffs(),true);
  event(1000,4000);
  event(3000,6000);
  event(8000,15000);
  event(9000);
  log.finish(11000,'Stopped');
  const row = saved[0].rows[0];
  assert.deepEqual(row.spans,[[0,5000],[7000,8000]]);
  assert.deepEqual(uptime(row,10000),{active:6000,percent:'60.0'});
  assert.ok(isRecord(saved[0]));
});

test('manual mode survives idle, clips untimed effects and never mutates an earlier view', () => {
  const {log,event,saved} = replay();
  log.start(1000,buffs(),true);
  event(1000,Infinity);
  const view = log.snapshot(6000);
  log.check(21000);
  log.hit(24000,buffs);
  log.finish(26000,'Death');
  assert.deepEqual(view.rows[0].spans,[[0,5000]]);
  assert.deepEqual(saved[0].rows[0].spans,[[0,25000]]);
  assert.equal(saved[0].manual,true);
  assert.ok(isRecord(JSON.parse(JSON.stringify(saved[0]))));
});

test('idle threshold splits on the next hit and excludes time after last damage', () => {
  const {log,event,saved} = replay();
  log.hit(1000,buffs);
  event(1000,7000);
  log.hit(3000,buffs);
  event(6000,12000);
  log.check(12999);
  assert.equal(saved.length,0);
  log.hit(13000,buffs);
  assert.deepEqual(saved[0].rows[0].spans,[[0,2000]]);
  log.check(23000);
  assert.equal(saved[1].duration,1000);
});

test('simultaneous expiry and refresh produce a single interval', () => {
  const {log,event,saved} = replay();
  log.start(1000,buffs(),false);
  event(1000,5000);
  event(5000);
  event(5000,9000);
  log.finish(7000,'Stopped');
  assert.deepEqual(saved[0].rows[0].spans,[[0,6000]]);
  assert.equal(uptime(saved[0].rows[0],6000).percent,'100.0');
});

test('a longer overlapping instance survives the shorter one', () => {
  const live = createLiveBuffs();
  live.observe('7','a',1000,1000,8000,1,false);
  live.observe('7','b',2000,2000,1000,1,false);
  assert.equal(live.endTimes(2100).get('7'),9000);
  live.remove('a',2500);
  assert.equal(live.endTimes(2500).get('7'),3000);
  assert.equal(live.endTimes(3000).size,0);
});

test('death clears the previous effects before the next fight and preserves Vigor recharge', () => {
  const tracker = createTimedBuffTracker(()=>{});
  for (const id of ['3006192','3006104','2205391']) {
    tracker.update({id,receivedAt:1000,startTime:1000,isAdd:true,instance:id,duration:15000,type:1});
  }
  assert.ok(tracker.snapshot().timers['3006192']);
  tracker.clear({keepVigorCooldown:true});
  assert.deepEqual(Object.keys(tracker.snapshot().timers),['2205392']);
  tracker.clear();
  assert.deepEqual(tracker.snapshot().timers,{});
});

test('malformed, overlapping and out-of-range saved spans are rejected', () => {
  const record = {start:1,manual:false,duration:10,reason:'Idle'};
  for (const spans of [[[0,11]],[[1,5],[3,8]],[[2,1]],[[0,null]],['x']]) {
    assert.equal(isRecord({...record,rows:[{id:'2',name:'Example',spans}]}),false);
  }
  assert.equal(isRecord({}),false);
  assert.equal(uptime({spans:[]},0).percent,'0.0');
});
