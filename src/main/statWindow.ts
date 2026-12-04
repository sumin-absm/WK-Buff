import {BrowserWindow, screen} from 'electron';
import fs from 'node:fs';
import path from 'node:path';

import {dragHandleIcon} from '../renderer/svgIcons';

import {getCooldownWinConfig, saveCooldownWinConfig, setupWinLocation} from './cooldownWin';
import {deepOverlay} from './deepOverlay';
import {isWindowValid, openStatWindow} from './main';
import {meter, unixTimeToLocalString} from './meter';
import {DefaultStatWindowConfig} from './statWindowConfig';

const TdDragHandleDiv = `<div class="tdDragHandle">${dragHandleIcon}</div>`;

Number.prototype.clamp =
    function(min, max) {
  return Math.min(Math.max(this, min), max);
}

const winState = {};

let window;
const cachedStats = {};

function sortStatConfigs(configs) {
  const statWindowConfig = getStatWindowConfig();
  configs.sort((a, b) => {
    const aVal = +statWindowConfig.stats[a].order;
    const bVal = +statWindowConfig.stats[b].order;
    return Number(aVal - bVal);
  });
}

export function updateStatWindow() {
  const statsConfig = getStatWindowConfig();
  if (!statsConfig.statWindowEnable) {
    if (isWindowValid(window)) {
      window.close();
    }
    return;
  } else {
    if (!isWindowValid(window)) {
      openStatWindow();
    }
  }
  sendStatWindowContent();
}

function sendStatWindowContent() {
  if (!isWindowValid(window)) {
    return;
  }

  const statsConfig = getStatWindowConfig();
  const data = {
    stats : {},
    statsConfig : statsConfig,
  };

  const sortedConfigs = [];
  let defaultIndex = 0;
  for (const k in statsConfig.stats) {
    if (isNaN(statsConfig.stats[k].order)) statsConfig.stats[k].order = defaultIndex;
    defaultIndex++;
    sortedConfigs.push(k);
  }
  sortStatConfigs(sortedConfigs);

  for (const k of sortedConfigs) {
    if (!statsConfig.stats[k].enable) continue;
    data.stats[k] = cachedStats[k] ? cachedStats[k] : undefined;
  }

  const result = {title : 'Stats', data : data};

  window.webContents.send('onAppData', 'statWindowContent', result);
}

function setupMouseCheck() {
  winState.mouseCheckInterval = setInterval(() => {
    if (!isWindowValid(window)) {
      clearInterval(winState.mouseCheckInterval);
      return;
    }

    let detectRectDip = {
      x : window.getPosition()[0] + winState.statWindowRect.x,
      y : window.getPosition()[1] + winState.statWindowRect.y,
      width : winState.statWindowRect.w,
      height : winState.statWindowRect.h,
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

export function setStatWindowState(key: string, value: any) {
  winState[key] = value;
}

export function statWindowInit(w: BrowserWindow) {
  if (!w) return;

  window = w;
  setupMouseCheck();
  setupWinLocation([ 'statWindowConfig', 'windowLocation' ], window);

  const statWindowConfig = getStatWindowConfig();

  sendStatWindowContent();
}

export function updateStat(name, value) {
  let displayValue = (value * 0.01).toFixed(2);
  const nonPercent = [ 'Attack', 'MAttack', 'Str', 'Int', 'Dex', 'ElementAttack' ];
  if (nonPercent.includes(name)) {
    displayValue = value;
  }
  // console.log(`${name}: ${displayValue}`);
  cachedStats[name] = displayValue;
  sendStatWindowContent();
}

function getStatWindowConfig() {
  // statWindow uses cooldownWindow's config
  const cooldownWinConfig = getCooldownWinConfig();
  if (!cooldownWinConfig.statWindowConfig) {
    cooldownWinConfig.statWindowConfig = JSON.parse(JSON.stringify(DefaultStatWindowConfig));
    saveCooldownWinConfig();
  }

  return cooldownWinConfig.statWindowConfig;
}

function saveStatWindowConfig(config) {
  const cooldownWinConfig = getCooldownWinConfig();
  cooldownWinConfig.statWindowConfig = config;
  saveCooldownWinConfig();
}

export function generateStatWindowSettings() {
  const statsConfig = getStatWindowConfig();

  const statWindowEnableContent = `
    <tr>
      <td class="tdName"><div>Stats Monitor Enable</div></td>
      <td><input type="checkbox" class="statWindowEnableCheckbox" id="checkbox_statWindowEnable" value="statWindowEnable" ${
      statsConfig.statWindowEnable ? 'checked' :
                                     ''} /><label for="checkbox_statWindowEnable"></label></td>
    </tr>`;

  let checkboxContent = '';
  const sortedConfigs = [];
  let defaultIndex = 0;
  for (const k in DefaultStatWindowConfig.stats) {
    // if (k.startsWith('Separator')) continue;

    if (isNaN(statsConfig.stats[k].order)) statsConfig.stats[k].order = defaultIndex;
    defaultIndex++;
    sortedConfigs.push(k);
  }
  sortStatConfigs(sortedConfigs);

  for (const k of sortedConfigs) {
    const enabled = statsConfig.stats[k] && statsConfig.stats[k].enable
    const id = `checkbox_${k}`;
    let settingName = k;
    const color = statsConfig.stats[k].color;


    checkboxContent += `
      <tr id="${k}">
        <td class="tdDragHandle">${TdDragHandleDiv}</td>
        <td class="tdName"><div style="color:${color};">${settingName}</div></td>
        <td><input type="checkbox" class="statCheckbox" id="${id}" value="${k}" ${
        enabled ? 'checked' : ''} /><label for="${id}"></label></td>
      </tr>`;
  }

  let min, max;
  const sliderName = 'Stats Font Size';
  min = 8;
  max = 24;
  const sliderContent = `
    <tr>
      <td class="tdName"><div>${sliderName}</div></td>
      <td><input type="range" id="statFontSize" min="${min}" max="${max}" value="${
      statsConfig.fontSize}">
    </tr>`;

  return `
    <div class="tableSeparator"></div>
    <table class="settingTable">
      <thead><tr><th colspan=3 class="tdName">Stats Monitor Settings</th></tr></thead>
      <tbody class="singleRow">
        ${statWindowEnableContent}
        ${sliderContent}
      </tbody>
    </table>
    <table class="settingTable table-dragable" id="statTable">
      <tbody class="singleRow">
        ${checkboxContent}
      </tbody>
    </table>`;
}
