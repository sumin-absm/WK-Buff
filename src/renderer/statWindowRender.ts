import {localize, setLocalizationTable} from './localization';
const cachedMeterConfig: MeterConfig = {};

function initialize(data) {}

function notifySize() {
  const r = $('.dragHandleButton')[0].getBoundingClientRect();
  window.electronApi.setStatWindowState('statWindowRect', {
    x : r.x,
    y : r.y,
    w : r.width,
    h : r.height,
  });
}

function dictsHaveSameKeys(d1, d2) {
  if (d1 == undefined || d2 == undefined) return false;

  const k1 = Object.keys(d1);
  const k2 = Object.keys(d2);
  if (k1.length != k2.length) return false;
  for (let i = 0; i < k1.length; i++) {
    if (k1[i] != k2[i]) return false;
  }
  return true;
}

let cachedStatData = {};
function processStatData(data: {}) {
  const table = $('.statTable')[0];

  let bNeedReset = !dictsHaveSameKeys(data.stats, cachedStatData.stats);
  bNeedReset |= cachedStatData.statsConfig &&
      (data.statsConfig.fontSize != cachedStatData.statsConfig.fontSize);

  if (bNeedReset) {
    table.innerHTML = '';
    $('.statText')[0].style.fontSize = `${data.statsConfig.fontSize}px`;
  }

  // console.log(JSON.stringify(data));

  for (const k in data.stats) {
    const displayValue = data.stats[k] != undefined ? data.stats[k] : ' ';
    const displayName = !k.startsWith('Separator') ? k : ' ';
    const clazz = k.startsWith('Separator') ? 'rowSeparator' : '';
    const color = k.startsWith('Separator') ? '#00000000' : data.statsConfig.stats[k].color;

    const t = $(`tr#${k}`)[0];
    if (t == undefined) {
      table.innerHTML += `
        <tr id="${k}" class="alignRightText ${clazz}" style="color: ${color};">
        <td id="${k}" class="alignRightText">${displayName}</td>
        <td id="${k}_v">${displayValue}</td>
        </tr>`;
    }
    $(`td#${k}_v`)[0].innerHTML = displayValue;

    if (cachedStatData.stats && data.stats[k] != undefined &&
        cachedStatData.stats[k] != undefined && data.stats[k] != cachedStatData.stats[k]) {
      // console.log(`${k} changed ${cachedStatData.stats[k]} -> ${data.stats[k]}`);

      const e = $(`tr#${k}`)[0];
      const cls = +data.stats[k] > +cachedStatData.stats[k] ? 'greenFlash' : 'redFlash';
      e.classList.remove('redFlash');
      e.classList.remove('greenFlash');
      e.offsetWidth;
      e.classList.add(cls);
    }
  }

  cachedStatData = data;
}

function updateDragHandleOpacity(hover) {
  $('.dragHandleButton').css('opacity', hover ? '1' : '0.5');
}

export function statWindowRenderMain() {
  cachedStatData = {};

  window.electronApi.onAppData((what: string, data: any) => {
    if (what == 'statWindowContent') {
      processStatData(data.data);

      // electron transparent windows are not resizable
      // resizeWindow(resizePaddings);
      initialize(data.data);
      notifySize();
    }

    if (what == 'setScale') {
      $('.statWindow').css('transform', `scale(${data})`);
      notifySize();
    }

    if (what == 'hover') {
      updateDragHandleOpacity(data);
    }
  });

  updateDragHandleOpacity(true);

  window.electronApi.windowReady();
}
