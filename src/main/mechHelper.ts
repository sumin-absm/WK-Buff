import {BrowserWindow, screen} from 'electron';

import {setupWinLocation} from './cooldownWin';
import {getDb, getEntityName, onNewBuff} from './games/sr/srserverShim';
import {isWindowValid, openMechHelper} from './main';
import {unixTimeToLocalString} from './meter';

let window;
let sendPositionTimeout;
let lastSendPositionTime;
const sendPositionMinIntervalMs = 100;
let clearResultTimeout;
const clearResultAfterMs = 20000;
let mechHelperEnable = false;
const raidTetherMechResult = {
  first : undefined,
  second : undefined,
  third : undefined,
};

export function updateMechHelperConfig(config) {
  if (config.enable != undefined) {
    if (config.enable && !isWindowValid(window)) {
      openMechHelper();
    }
    if (!config.enable && isWindowValid(window)) {
      window.close();
    }
  }
}

export function sendMechHelperPositions(entityPositions) {
  if (!isWindowValid(window)) {
    return;
  }

  const doSend = () => {
    lastSendPositionTime = Date.now();
    window.webContents.send('onAppData', 'entityPositions', entityPositions);
  };

  clearTimeout(sendPositionTimeout);
  if (Date.now() - lastSendPositionTime > sendPositionMinIntervalMs) {
    doSend();
  } else {
    const delayTime = Math.max(20, sendPositionMinIntervalMs - (Date.now() - lastSendPositionTime));
    sendPositionTimeout = setTimeout(doSend, delayTime);
  }
}

function setEntityPositionContent() {
  const content = `<canvas id="entityPositions" width="500" height="500">`;
  window.webContents.send('onAppData', 'mechHelperContent', content);
}

function findAllEntitiesWithBuff(buffId, buffDb) {
  const result = [];
  for (const i of Object.keys(buffDb)) {
    if (buffDb[i][buffId.toString()] != undefined) {
      result.push(i.toString());
    }
  }
  return result;
}

const winState = {};
export function setMechHelperState(key: string, value: any) {
  winState[key] = value;
}

function setupMouseCheck() {
  winState.mouseCheckInterval = setInterval(() => {
    if (!isWindowValid(window)) {
      clearInterval(winState.mouseCheckInterval);
      return;
    }

    if (!winState.windowRect) {
      return;
    }

    let detectRectDip = {
      x : window.getPosition()[0] + winState.windowRect.x,
      y : window.getPosition()[1] + winState.windowRect.y,
      width : winState.windowRect.w,
      height : winState.windowRect.h,
    };
    const detectRect = screen.dipToScreenRect(window, detectRectDip);

    const xmin = detectRect.x
    const ymin = detectRect.y
    const xmax = detectRect.x + detectRect.width;
    const ymax = detectRect.y + detectRect.height;
    const {x, y} = screen.dipToScreenPoint(screen.getCursorScreenPoint());

    const hover = (x.clamp(xmin, xmax) == x && y.clamp(ymin, ymax) == y);

    if (winState.hover !== hover) {
      winState.hover = hover;
      setWindowControllable(hover);
      window.webContents.send('onAppData', 'hover', hover);
    }
  }, 200);

  // reset states
  winState.hover = undefined;
  winState.ignoreMouseEvents = undefined;
  // set initial controllable to false
  setWindowControllable(false);
}

function setWindowControllable(enable: boolean) {
  const ignore = !enable;
  if (winState.ignoreMouseEvents === ignore) return;

  winState.ignoreMouseEvents = ignore;
  window.setIgnoreMouseEvents(ignore, {forward : true});
}

function generateTetherMechContent(mechResult) {
  const markerAdditional = {
    '1' : '',
    '2' : '',
    '3' : '',
    '4' : '',
  };
  let callout = '';
  if (markerAdditional[mechResult.first] != undefined) {
    markerAdditional[mechResult.first] = ' 1st';
    callout += `${mechResult.first}`;
  }
  if (markerAdditional[mechResult.second] != undefined) {
    markerAdditional[mechResult.second] = '  2nd';
    callout += ` -- ${mechResult.second}`;
  }
  if (markerAdditional[mechResult.third] != undefined) {
    markerAdditional[mechResult.third] = '  3rd';
    callout += ` -- ${mechResult.third}`;
  }

  const content = `
  Crystal Mech
  <table style="width:400px;">
    <tbody>
      <tr>
        <td>(3)${markerAdditional['3']}\n</td>
        <td> \n</td>
        <td>(4)${markerAdditional['4']}\n</td>
      </tr>
      <tr>
        <td>(1)${markerAdditional['1']}\n</td>
        <td> \n</td>
        <td>(2)${markerAdditional['2']}\n</td>
      </tr>
    <tbody>
  </table>
  Callout: ${callout}`;

  return content;
}

function generatePlayersWithBuffContent(buffId, text) {
  let entities;
  const db = getDb();
  entities = findAllEntitiesWithBuff(buffId, db.buffs);
  if (entities.length) {
    const duration = Number(db.buffs[entities[0]][buffId.toString()].duration) / 1000;
    let content = `<br>${text} (${duration}s) -- `;
    for (const entityId of entities) {
      const name = getEntityName(entityId);
      content += `${name}, `;
    }
    return content;
  }

  return '';
}

export function generateMechHelperSettings() {
  return `
    <div class="tableSeparator"></div>
    <table class="settingTable">
      <thead><tr><th colspan=2 class="tdName">Mech Helper</th></tr></thead>
      <tbody class="singleRow">
        <td class="tdName">Season 3 Raid 3 Crystal Mech</td>
        <td colspan=1><input type="checkbox" id="mechHelpers3r3" ${
      mechHelperEnable ? 'checked' : ''} /><label for="mechHelpers3r3"></label></td>
      </tbody>
    </table>`;
}

export function mechHelperInit(w: BrowserWindow) {
  if (!w) return;

  window = w;

  setupMouseCheck();
  setupWinLocation([ 'mechHelper', 'windowLocation' ], window);

  // setEntityPositionContent();

  onNewBuff((targetId, buffId, buffDb) => {
    const marker1 = 829372;
    const marker2 = 829373;
    const marker3 = 829374;
    const tetherId = 829318;

    const spread1 = 829306;
    const spread2 = 829307;

    // test
    // const marker2 = 2205271;
    // const tetherId = 31201;
    // const spread2 = 2205271;

    const buffOfInterest = [ marker1, marker2, marker3, tetherId, spread1, spread2 ];
    const tetherPointMapping = {
      '110400' : '1',
      '110399' : '5',
      '109914' : '2',
      '110403' : '3',
      '110402' : '6',
      '110401' : '4',
    };
    // |-----------------------|
    // |    3    |   6   |  4  |
    // | turrets | boss  |     |
    // |    1    | * 5   |  2  | * is the entrance

    if (buffOfInterest.includes(buffId)) {
      if (buffDb[targetId] == undefined) return;

      let marker = undefined;
      let bHasTether = false;
      let tetherPoint = undefined;
      for (const b of Object.keys(buffDb[targetId])) {
        if (b == marker1.toString()) marker = 'first';
        if (b == marker2.toString()) marker = 'second';
        if (b == marker3.toString()) marker = 'third';
        if (b == tetherId.toString()) bHasTether = true;

        if (bHasTether) {
          const fireUuid = buffDb[targetId][tetherId.toString()].fireUuid.toString();
          tetherPoint = fireUuid;
          if (Object.keys(tetherPointMapping).includes(fireUuid)) {
            tetherPoint = tetherPointMapping[fireUuid];
          }
        }
      }

      let content = '';
      if (marker != undefined && bHasTether) {
        raidTetherMechResult[marker] = tetherPoint;
        content = generateTetherMechContent(raidTetherMechResult);
      }

      content += generatePlayersWithBuffContent(spread1, 'StayAway');
      content += generatePlayersWithBuffContent(spread2, 'StayAway Delayed');

      if (content != '') {
        window.webContents.send('onAppData', 'mechHelperContent', content);

        if (clearResultTimeout != undefined) {
          clearTimeout(clearResultTimeout);
        }

        clearResultTimeout = setTimeout(() => {
          raidTetherMechResult.first = undefined;
          raidTetherMechResult.second = undefined;
          raidTetherMechResult.third = undefined;
          window.webContents.send('onAppData', 'mechHelperContent', '');
        }, clearResultAfterMs);
      }
    }
  });


  if (0) {
    // test content
    window.webContents.send(
        'onAppData', 'mechHelperContent',
        generateTetherMechContent({first : '2', second : '4', third : '1'}));
  }

  window.on('close', () => {
    mechHelperEnable = false;
  });
  mechHelperEnable = true;
}
