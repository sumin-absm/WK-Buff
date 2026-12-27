import {uptime, type RecordView} from '../main/combatLog';
import {resizeWindowHeight} from './resizeWindow';

function clock(ms:number) {
  const seconds = Math.floor(ms/1000);
  return Math.floor(seconds/60) + ':' + String(seconds%60).padStart(2,'0');
}
const seconds = (ms:number) => (ms/1000).toFixed(1) + 's';
function span(value:string) {
  const text = document.createElement('span');
  text.textContent = value;
  return text;
}

export function setupCombat() {
  const get = (id:string) => document.getElementById('combat' + id)!;
  const panel = get('') as HTMLDetailsElement;
  const auto = get('Auto') as HTMLInputElement;
  const button = get('Button') as HTMLButtonElement;
  const history = get('History') as HTMLSelectElement;
  const rows = get('Rows');
  let selection:number | undefined;
  let lastOptions = '';
  let lastDetail = '';
  let request = 0;
  let saving = false;
  let active = false;
  let reading = false;

  function draw(record?:RecordView) {
    get('Axis').hidden = !record?.rows.length;
    if (!record) {
      get('Info').textContent = 'No fights yet. Up to 30 completed fights are kept on this PC.';
      rows.replaceChildren();
      return;
    }
    const {duration,manual,reason} = record;
    get('Info').textContent = [manual ? 'Manual' : 'Auto',reason,seconds(duration),
      record.rows.length ? 'Hover over a bar for timing' : 'No buffs enabled at the start'].join(' · ');
    get('Mid').textContent = clock(duration/2);
    get('End').textContent = clock(duration);
    const fragment = document.createDocumentFragment();
    for (const row of record.rows) {
      const {active,percent} = uptime(row,duration);
      const item = document.createElement('div');
      item.className = 'combatRow';
      const name = span(row.name);
      name.title = row.name + ' · ' + row.id;
      const track = span('');
      track.className = 'combatTrack';
      track.title = 'Inactive for ' + seconds(duration-active);
      for (const [a,b] of row.spans) {
        const segment = span('');
        segment.style.left = (100*a/duration) + '%';
        segment.style.width = (100*(b-a)/duration) + '%';
        segment.title = seconds(a) + ' – ' + seconds(b) + ' · Active for ' + seconds(b-a);
        track.append(segment);
      }
      item.append(name,track,span(seconds(active)),span(percent+'%'));
      fragment.append(item);
    }
    rows.replaceChildren(fragment);
  }

  async function refresh(command='view') {
    if (saving || (!panel.open && command === 'view')) return;
    reading = true;
    const current = ++request;
    if (command !== 'view') {
      selection = undefined;
      saving = true;
    }
    try {
      const data = await window.electronApi.combatAction(command,selection);
      if (current !== request || !data) return;
      const {recording,records,detail} = data;
      active = recording;
      auto.checked = data.auto;
      auto.disabled = recording;
      button.disabled = false;
      button.textContent = recording ? 'Finish & save' : 'Start manual';
      get('State').textContent = recording ? '● Recording' : '';
      get('Hint').textContent = data.auto
        ? 'Starts on your first hit. After 10s without damage, the fight ends at your last hit.'
        : 'Start and finish manually to include downtime. Buffs are selected at the start.';
      get('Error').textContent = data.warning;
      if (!records.some(r=>r.start === selection)) selection = undefined;
      const options = JSON.stringify([recording,records]);
      if (options !== lastOptions) {
        history.replaceChildren(new Option(recording ? 'Live fight' : 'Latest fight',''));
        for (const r of records) {
          const date = new Date(r.start).toLocaleString();
          history.add(new Option([date,clock(r.duration),r.manual ? 'Manual' : 'Auto'].join(' · '), String(r.start)));
        }
        history.disabled = !records.length;
        lastOptions = options;
      }
      history.value = selection === undefined ? '' : String(selection);
      const stamp = [detail?.start,detail?.duration,detail?.reason].join('/');
      if (stamp !== lastDetail) {
        lastDetail = stamp;
        draw(detail);
      }
    } catch {
      get('Error').textContent = 'Could not update combat analysis. Check folder permissions and try again.';
    } finally {
      if (current === request) saving = reading = false;
    }
  }
  panel.ontoggle = () => { void refresh(); resizeWindowHeight(window,20,800); };
  button.onclick = () => void refresh(active ? 'finish' : 'start');
  auto.onchange = () => void refresh(auto.checked ? 'autoOn' : 'autoOff');
  history.onchange = () => {
    selection = Number(history.value) || undefined;
    void refresh();
  };
  setInterval(() => { if (!reading && panel.open && !document.hidden) void refresh(); },1000);
}
