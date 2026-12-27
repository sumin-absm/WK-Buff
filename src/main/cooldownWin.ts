import {createCombatHistory} from './combatHistory';
import {cleanName, readProfile, warningOptions} from './profiles';
import {BrowserWindow, dialog, screen} from 'electron';
import fs from 'node:fs';
import path from 'node:path';

import {dragHandleIcon} from '../renderer/svgIcons';

import {DefaultCooldownWinConfig, migrateCooldownSettings, SupportedCooldowns} from './cooldownWinConfig';
import {deepOverlay} from './deepOverlay';
import {shimEventHooks, timedBuffTracker} from './games/sr/srserverShim.ts'
import {liveBuffs} from './games/sr/liveBuffs';
import srData from './games/sr/srGameData.json';
import {timedBuffIds} from './games/sr/timedBuffs';
import {phantomArrowResetId} from './games/sr/timedBuffs';
import {getAppInstalledPath, isWindowValid, openStatWindow} from './main';
import {generateMechHelperSettings, updateMechHelperConfig} from './mechHelper';
import {meter, unixTimeToLocalString} from './meter';
import {generateStatWindowSettings, updateStatWindow} from './statWindow';

const TdDragHandleDiv = `<div class="tdDragHandle">${dragHandleIcon}</div>`;

Number.prototype.clamp = function(min, max) {
  return Math.min(Math.max(this, min), max);
};

const defaultConfigPath = path.join(getAppInstalledPath(), 'cooldownWinConfig.json');
const cooldownWinState = {
  'configPath' : defaultConfigPath,
};

let cooldownWinConfig: Record<string, any> = {};
export const layoutSlots = [1, 2, 3];

export function activeLayout() {
  return layoutSlots.includes(cooldownWinConfig.activeLayout) ? cooldownWinConfig.activeLayout : 1;
}

export function profileName(slot: number) {
  return cooldownWinConfig.profileNames?.[slot] || 'Preset ' + slot;
}
function warningSeconds(id: string) {
  const value = cooldownWinConfig.cooldowns[id]?.warningSeconds;
  return warningOptions.includes(value) ? value : 0;
}

function exportActive() {
  const {windowScale, radius, cooldowns} = cooldownWinConfig;
  const buffs = barConfigs().filter(c => !c.disable);
  sortCooldownConfigs(buffs);
  return {format:'WK-Buff/1', name:profileName(activeLayout()), windowScale:Number(windowScale),
    radius:Number(radius), buffs:buffs.map(({id, custom}, order) => ({
      id, order, enable:!!cooldowns[id].enable, warningSeconds:warningSeconds(id),
      customName:custom ? cooldowns[id].customName : undefined,
    }))};
}

export function profileAction(win: BrowserWindow, action: string, value: any, slot: number) {
  if (slot !== activeLayout()) throw Error('Profile changed. Try again.');
  const before = cooldownWinConfig;
  const names = {...before.profileNames};
  const filters = [{name:'WK-Buff profile', extensions:['json']}];
  const confirm = (message:string) => dialog.showMessageBoxSync(win, {
    type:'question', buttons:['Cancel', 'Replace'], defaultId:0, cancelId:0, message,
  }) === 1;
  let next = {...before, profileNames:names};
  if (action === 'export') {
    const data = exportActive();
    readProfile(data);
    const dest = dialog.showSaveDialogSync(win, {filters, defaultPath:'WK-Buff-profile-' + slot + '.json'});
    if (!dest) return 'Cancelled';
    if (!dest.toLowerCase().endsWith('.json') || ['cooldownwinconfig.json','combathistory.json'].includes(path.basename(dest).toLowerCase()))
      throw Error('Choose a separate .json file.');
    fs.writeFileSync(dest, JSON.stringify(data,null,2), 'utf8');
    return 'Profile exported.';
  } else if (action === 'import') {
    const file = dialog.showOpenDialogSync(win, {filters, properties:['openFile']})?.[0];
    if (!file) return 'Cancelled';
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size > 65536) throw Error('Choose a profile smaller than 64 KB.');
    const data = readProfile(JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,'')));
    if (!confirm('Replace slot ' + slot + ' (' + profileName(slot) + ') with ' + data.name + '?')) return 'Cancelled';
    names[slot] = data.name;
    Object.assign(next, data.layout);
  } else if (action === 'rename') {
    names[slot] = cleanName(value);
  } else if (action === 'copy') {
    if (!layoutSlots.includes(value) || value === slot) throw Error('Choose a different slot.');
    if (!confirm('Replace the buff settings in slot ' + value + ' (' + profileName(value) + ')?')) return 'Cancelled';
    next = {...next, layouts:{...before.layouts, [value]:readProfile(exportActive()).layout}};
  } else if (action === 'reset') {
    if (!confirm('Restore defaults for slot ' + slot + ' and remove its custom buffs?')) return 'Cancelled';
    delete names[slot];
    Object.assign(next,structuredClone(DefaultCooldownWinConfig));
  } else throw Error('Unknown action.');
  cooldownWinConfig = next;
  try { saveCooldownWinConfig(); } catch (err) { cooldownWinConfig = before; throw err; }
  if (action === 'reset' || action === 'import') sendCooldownWinContent();
  return action === 'copy' ? 'Copied to slot ' + value + '.' : 'Profile saved.';
}

// Keep the active layout in the original fields for compatibility with v0.1.x.
export function switchLayout(slot: number) {
  const current = activeLayout();
  if (!layoutSlots.includes(slot) || slot === current) return false;
  const previous = cooldownWinConfig;
  const {windowScale, radius, cooldowns} = previous;
  const layouts = {...previous.layouts, [current] : {windowScale, radius, cooldowns}};
  const next = layouts[slot] ?? layouts[current];
  delete layouts[slot];
  const buffs = structuredClone(next.cooldowns);
  migrateCooldownSettings(buffs);
  const defaults = structuredClone(DefaultCooldownWinConfig.cooldowns);
  deepOverlay(defaults, buffs);
  cooldownWinConfig = {...previous, activeLayout : slot, layouts,
    windowScale : next.windowScale, radius : next.radius, cooldowns : defaults};
  try {
    saveCooldownWinConfig();
  } catch (error) {
    cooldownWinConfig = previous;
    throw error;
  }
  sendCooldownWinContent();
  return true;
}
let window;
const shownCustom = new Set<string>();


function sortCooldownConfigs(configs) {
  configs.sort((a, b) => {
    const aVal = +cooldownWinConfig.cooldowns[a.id].order;
    const bVal = +cooldownWinConfig.cooldowns[b.id].order;
    return Number(aVal - bVal);
  });
}


function safeLabel(name: string) {
  return name.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function builtIn(id: string) {
  return timedBuffIds.includes(id) || SupportedCooldowns.some(c => c.id === id);
}
function customEntries() {
  return Object.keys(cooldownWinConfig.cooldowns ?? {}).filter(id =>
    /^[1-9]\d{0,9}$/.test(id) && !builtIn(id) && typeof cooldownWinConfig.cooldowns[id]?.customName === 'string');
}
function barConfigs(): typeof SupportedCooldowns {
  return [...SupportedCooldowns, ...customEntries().map(id => {
    const name = safeLabel(cooldownWinConfig.cooldowns[id].customName);
    return {id, custom:true, settingName:name + ' · ' + id, timerLabel:name,
      icon:'', bgColor:'#506174', fgColor:'#76dcf6'};
  })];
}
function buffName(id: string) {
  return cooldownWinConfig.cooldowns[id]?.customName ||
      SupportedCooldowns.find(c => c.id === id)?.settingName || srData.buff_names[id] || 'Buff ' + id;
}
export function buffFinder(action: string, id: string, label: string) {
  if (action === 'list') return liveBuffs.list(Date.now()).map(row => ({
    ...row, name:buffName(row.id), known:builtIn(row.id) || !!cooldownWinConfig.cooldowns[row.id]?.customName,
  }));
  if (typeof id !== 'string' || !/^[1-9]\d{0,9}$/.test(id) || Number(id) > 4294967295)
    return 'Enter a valid numeric buff ID.';
  if (builtIn(id)) return 'This ID is handled by a built-in tracker.';
  const old = cooldownWinConfig.cooldowns;
  const updated = {...old};
  if (action === 'remove') {
    if (!old[id]?.customName) return 'Custom buff not found.';
    delete updated[id];
  } else if (action === 'add') {
    if (old[id]?.customName) return 'Already registered in this preset.';
    if (customEntries().length >= 24) return 'This preset already has 24 custom buffs.';
    const name = typeof label === 'string' ? label.trim() : '';
    if (name.length > 24) return 'Use up to 24 characters.';
    updated[id] = {enable:true, customName:name || String(buffName(id)).slice(0,24),
      order:1 + Math.max(0, ...Object.values(old).map((c:any) => Number(c.order) || 0))};
  } else return 'Unknown action.';
  cooldownWinConfig.cooldowns = updated;
  try { saveCooldownWinConfig(); } catch {
    cooldownWinConfig.cooldowns = old;
    return 'Could not save the settings file.';
  }
  sendCooldownWinContent();
  return '';
}

function sendTimedBuffs() {
  if (!isWindowValid(window)) return;
  const snapshot = timedBuffTracker.snapshot();
  if (shownCustom.size) {
    const active = liveBuffs.current(Date.now());
    for (const id of shownCustom) {
      const buff = active.get(id);
      if (buff) snapshot.timers[id] = buff;
    }
  }
  window.webContents.send('onAppData', 'setTimedBuffs', snapshot);
}

function sendCooldownWinContent() {
  shownCustom.clear();
  let content = '';

  const circles = [];
  const configs = {};

  const sortedConfigs = [];
  let defaultIndex = 0;
  for (const c of barConfigs()) {
    const enabled = cooldownWinConfig.cooldowns[c.id] && cooldownWinConfig.cooldowns[c.id].enable;
    if (!enabled || c.disable) continue;

    if (isNaN(cooldownWinConfig.cooldowns[c.id].order))
      cooldownWinConfig.cooldowns[c.id].order = defaultIndex;
    defaultIndex++;
    sortedConfigs.push(c);
  }
  sortCooldownConfigs(sortedConfigs);

  // Reserve space for the controls, bar padding and the gap between 100px tiles.
  const [width, height] = window.getSize();
  const zoom = Math.min(1, Math.max(0.2, Number(cooldownWinConfig.windowScale) / 100 || 1));
  const columns = Math.max(1, Math.floor(((width - 120) / zoom - 10) / 110));
  const rows = Math.ceil(sortedConfigs.length / columns);
  const needed = Math.max(240, Math.ceil((rows * 110 + 20) * zoom));
  if (height !== needed) window.setSize(width, needed, false);
  const stackDisplayId = sortedConfigs.find(config => config.statSymphony)?.id;
  for (const c of sortedConfigs) {
    const id = c.id;
    const radius = cooldownWinConfig.radius;
    let circleRadius = radius;
    const shadow = '#080808';
    let icon = `<div class="cooldownText" id="${id}_text"></div>`;
    if (c.icon) {
      icon = `<img src="../../${c.icon}" />${icon}`;
    }

    if (c.timerLabel && !c.custom) {
      const isPhantomArrow = id === phantomArrowResetId;
      const recharge = c.rechargeId ? `
        <div class="cooldownCircle" style="z-index: 2;">
          <svg xmlns="http://www.w3.org/2000/svg">
            <circle id="${c.rechargeId}" class="timedBuffProgress" cx="50" cy="50"
              stroke-width="3" stroke="#f5d182" fill="none" r="${Number(radius) - 6}"/>
          </svg>
        </div>
        <div class="timedBuffRecharge" id="${id}_recharge"></div>` : '';
      icon = `
        <div class="timedBuffIcon" style="--icon-size: ${2 * radius - 8}px; --icon-scale: ${c.iconScale};">
          <img src="../../${c.icon}" alt="" />
        </div>
        <div class="timedBuffLabel">${c.timerLabel}</div>
        <div class="${isPhantomArrow ? 'timedBuffReset' : 'cooldownText timedBuffDuration'}" id="${id}_text"></div>
        ${id === stackDisplayId ? '<div class="timedBuffStacks" id="statSymphonyStacks" title="Stat Symphony stacks"></div>' : ''}
        ${isPhantomArrow ? '<div class="cooldownText timedBuffDuration" id="phantomArrowStacks" title="Phantom Arrow stacks">0</div>' : ''}
        ${recharge}`;
    }

    if (c.custom) {
      shownCustom.add(id);
      icon = `<div class="customDisc" style="width:${2 * radius}px;height:${2 * radius}px"></div>
        <div class="timedBuffLabel customLabel">${c.timerLabel}</div>
        <div class="cooldownText timedBuffDuration" id="${id}_text"></div>
        <div class="timedBuffStacks" id="customStack_${id}"></div>`;
    }

    // exCricle
    let exCricle = '';
    if (c.exCircleId) {
      const exStrokeWidth = c.exCricleStrokeWidth;
      const exRadius = Number(radius) + Number(exStrokeWidth) / 2 + 1;
      const exFg = c.exFgColor ? c.exFgColor : c.fgColor;
      exCricle = `
      <div class="cooldownCircle${c.reverse ? ' reverseCircle' : ''}" style="z-index: 2;">
        <svg xmlns="http://www.w3.org/2000/svg">
          <circle id="${c.exCircleId}" class="circle_animation" cy="50" cx="50" stroke-width="${
          exStrokeWidth}" stroke="${exFg}" fill="none" r="${exRadius}"/>
        </svg>
      </div>`;
    }

    content += `
      <div class="cooldownContainer" style="--warning-inset: ${43 - Number(radius)}px">
        ${exCricle}
        <div class="cooldownCircle${c.reverse ? ' reverseCircle' : ''}" style="z-index: 1;">
          <svg xmlns="http://www.w3.org/2000/svg">
            <circle id="${id}" class="${c.timerLabel ? 'timedBuffProgress' : 'circle_animation'}" cy="50" cx="50" stroke-width="9" stroke="${
        c.fgColor}" fill="none" r="${circleRadius}"/>
          </svg>
        </div>
        <div class="cooldownCircle circle_bg">
          <svg xmlns="http://www.w3.org/2000/svg">
            <circle class="circle_bg" cy="50" cx="50" stroke-width="8" stroke="${
        c.bgColor}" fill="none" r="${radius}"/>
          </svg>
        </div>
        <div class="cooldownCircle circle_bg_shadow">
          <svg xmlns="http://www.w3.org/2000/svg">
            <circle class="circle_bg" cy="50" cx="50" stroke-width="12" stroke="${
        shadow}" fill="none" r="${radius}"/>
          </svg>
        </div>
        <div class="cooldownCenter preventSelect">
          ${icon}
        </div>
      </div>`;

    if (!c.timerLabel) circles.push(id);
    if (c.exCircleId) {
      circles.push(c.exCircleId);
    }
    configs[id] = {...c, warningSeconds:warningSeconds(id)};
  }

  const result = {
    title : 'WK-Buff',
    html : content,
    data : {
      circles : circles,
      configs : configs,
    }
  };

  window.webContents.send('onAppData', 'cooldownWinContent', result);
  sendTimedBuffs();

  const scale = Number(cooldownWinConfig.windowScale) / 100;
  window.webContents.send('onAppData', 'setScale', scale);

  updateBuffIdWatchList();
}

export function cooldownWinHandleBuff(data: any) {
  if (!isWindowValid(window)) return;
  if (!cooldownWinState.buffIdWatchList || !cooldownWinState.buffIdWatchList[data.id]) return;

  const parentId = cooldownWinState.buffIdWatchList[data.id];
  let config;
  for (const c of barConfigs()) {
    if (c.id == parentId) {
      config = c;
      break;
    }
  }
  if (!config) return;
  // console.log(`cooldownWinHandleBuff: ${JSON.stringify(data)}`);

  if (config.bIsBuffFromSelf && !data.bIsFromMe) return;

  const id = data.id;
  const duration = config.duration ? config.duration : data.duration;
  const endTime = data.startTime + data.duration;

  // if (data.id == '3002412') {
  //   let debugMsg = `cooldownWinHandleBuff: ${data.id}`;
  //   debugMsg += `-- ${timeLeft}Ms / ${data.duration}Ms`;
  //   debugMsg += ` (${config.duration ? config.duration : ''})`;
  //   debugMsg += ` ${unixTimeToLocalString(data.startTime)}--${unixTimeToLocalString(endTime)}`;
  //   console.log(debugMsg);
  // }

  // if it's configured to showStack, it will reset the stack text
  // to empty string when cd is over otherwise it stay as undefined and doesn't change
  // (for cases like 梦箭 where it uses different buff id for stack)
  const defaultName = config.showStack ? '' : undefined;

  let text;
  if (config.stackId == data.id || (config.showStack && data.stack > -1)) {
    text = `${data.stack}`;
  }
  const cooldown = {
    id : data.id,
    config : config,
    duration : duration,
    endTime : endTime,
    defaultName : defaultName,
    text : text,
  };
  // console.log(`sending:\n${JSON.stringify(cooldown, null, 2)}`);
  window.webContents.send('onAppData', 'setCooldown', cooldown);
}

function setupMouseCheck() {
  cooldownWinState.mouseCheckInterval = setInterval(() => {
    if (!isWindowValid(window)) {
      clearInterval(cooldownWinState.mouseCheckInterval);
      return;
    }

    const controls = cooldownWinState.cooldownWindowRect;
    if (!controls) return;

    const [windowX, windowY] = window.getPosition();
    const detectRectDip = {
      x : windowX + controls.x,
      y : windowY + controls.y,
      width : controls.w,
      height : controls.h,
    };
    const detectRect = screen.dipToScreenRect(window, detectRectDip);

    const xmin = detectRect.x
    const ymin = detectRect.y
    const xmax = detectRect.x + detectRect.width;
    const ymax = detectRect.y + detectRect.height;
    const {x, y} = screen.dipToScreenPoint(screen.getCursorScreenPoint());

    const hover = (x.clamp(xmin, xmax) == x && y.clamp(ymin, ymax) == y);

    // console.log(`mouseCheck: (${x}, ${y})\nr: ${JSON.stringify(detectRect)} -- [${xmin} - ${
    //     xmax}]  [${ymin} - ${ymax}]  hover:${hover}`);

    if (cooldownWinState.hover !== hover) {
      cooldownWinState.hover = hover;
      setWindowControllable(hover);
      window.webContents.send('onAppData', 'hover', hover);
    }
  }, 200);

  // reset states
  cooldownWinState.hover = undefined;
  cooldownWinState.ignoreMouseEvents = undefined;
  // set initial controllable to false
  setWindowControllable(false);
}

export function getCooldownWinBounds() {
  if (!isWindowValid(window)) {
    return undefined;
  }
  let [x, y] = window.getPosition();
  let [w, h] = window.getSize();
  if (cooldownWinState.cooldownWindowRect) {
    const r = cooldownWinState.cooldownWindowRect;
    x += r.x;
    y += r.y;
    w = r.w;
    h = r.h;
  }
  return [ x, y, w, h ];
}

function setWindowControllable(enable: boolean) {
  const ignore = !enable;
  if (cooldownWinState.ignoreMouseEvents === ignore) return;

  cooldownWinState.ignoreMouseEvents = ignore;
  window.setIgnoreMouseEvents(ignore, {forward : true});
}

export function setCooldownWinState(key: string, value: any) {
  cooldownWinState[key] = value;
}

export function resetOverlayPositions(bar: BrowserWindow, stats: BrowserWindow) {
  const area = screen.getPrimaryDisplay().workArea;
  const barPosition = {x : area.x + Math.max(0, Math.floor((area.width - bar.getSize()[0]) / 2)),
                       y : area.y + 24};
  const statsPosition = {x : area.x + Math.max(0, area.width - 316),
                         y : area.y + Math.max(0, Math.min(280, area.height - 500))};
  cooldownWinConfig.windowLocation = barPosition;
  cooldownWinConfig.statWindowConfig ??= {};
  cooldownWinConfig.statWindowConfig.windowLocation = statsPosition;
  bar.setPosition(barPosition.x, barPosition.y);
  if (isWindowValid(stats)) stats.setPosition(statsPosition.x, statsPosition.y);
  saveCooldownWinConfig();
}

export function setupWinLocation(keys: [ string ], win) {
  let winLocation;
  try {
    let obj = cooldownWinConfig;
    for (const i in keys) {
      const k = keys[i];
      if (i == keys.length - 1) {
        winLocation = obj[k];
      } else {
        obj = obj[k];
      }
    }
  } catch {
  }

  if (winLocation) {
    win.setPosition(winLocation.x, winLocation.y);
  }

  win.on('moved', () => {
    const [x, y] = win.getPosition();
    setCooldownWinConfig(keys, {x : x, y : y});
  });
}

let combatHistory: ReturnType<typeof createCombatHistory> | undefined;

function trackedBuffs() {
  const buffs = barConfigs().filter(c => !c.disable && cooldownWinConfig.cooldowns[c.id]?.enable);
  sortCooldownConfigs(buffs);
  return buffs.map(c => ({id:c.id, name:c.custom ? buffName(c.id) : c.timerLabel || buffName(c.id)}));
}

export function combatAction(command:string, key?:number) {
  return combatHistory?.action(command,key);
}

export function finishCombat() {
  combatHistory?.end('Exit');
}

export function cooldownWinInit(w: BrowserWindow) {
  if (!w) return;

  window = w;
  shimEventHooks.liveBuffEvent['cooldownWin'] = id => {
    if (shownCustom.size && (!id || shownCustom.has(id))) sendTimedBuffs();
  };
  shimEventHooks.timedBuffEvent['cooldownWin'] = sendTimedBuffs;
  loadConfig();
  combatHistory ??= createCombatHistory(path.join(getAppInstalledPath(),'combatHistory.json'),trackedBuffs,
    () => cooldownWinConfig.autoRecord !== false, enabled => {
      const previous = cooldownWinConfig.autoRecord;
      cooldownWinConfig.autoRecord = enabled;
      try { saveCooldownWinConfig(); } catch (error) {
        cooldownWinConfig.autoRecord = previous;
        throw error;
      }
    });
  setupMouseCheck();
  setupWinLocation([ 'windowLocation' ], window);

  sendCooldownWinContent();

  if (!(cooldownWinConfig.statWindowConfig &&
        cooldownWinConfig.statWindowConfig.statWindowEnable == false)) {
    openStatWindow();
  }

  shimEventHooks.serverChangeEvent['cooldownWin'] = () => {
    // reset all cooldown on serverChangeEvent
    if (isWindowValid(window)) sendCooldownWinContent();
  };
}

export function getCooldownWinConfig() {
  if (Object.keys(cooldownWinConfig) == 0) {
    loadConfig();
  }
  return cooldownWinConfig;
}

function updateBuffIdWatchList() {
  cooldownWinState.buffIdWatchList = {};
  for (const c of barConfigs()) {
    const enabled = cooldownWinConfig.cooldowns[c.id] && cooldownWinConfig.cooldowns[c.id].enable;
    if (!enabled || c.disable || c.timerLabel) continue;

    // use a dict to track buffIdWatchList
    cooldownWinState.buffIdWatchList[c.id] = c.id;
    if (c.stackId) cooldownWinState.buffIdWatchList[c.stackId] = c.id;
    if (c.exCircleId) cooldownWinState.buffIdWatchList[c.exCircleId] = c.id;
    if (c.resetTextOnTimeoutId) cooldownWinState.buffIdWatchList[c.resetTextOnTimeoutId] = c.id;
  }
}

function loadConfig() {
  try {
    const configPath = cooldownWinState.configPath;
    cooldownWinConfig = JSON.parse(JSON.stringify(DefaultCooldownWinConfig));
    const userConfig =
        fs.existsSync(configPath) ? JSON.parse(fs.readFileSync(configPath).toString()) : {};
    if (userConfig.cooldowns) migrateCooldownSettings(userConfig.cooldowns);
    deepOverlay(cooldownWinConfig, userConfig);
    updateBuffIdWatchList();
    if (cooldownWinConfig.mechHelper) {
      updateMechHelperConfig(cooldownWinConfig.mechHelper);
    }
    saveCooldownWinConfig();
  } catch (e) {
    console.error(`failed to loadConfig`, e);
  }
}

export function saveCooldownWinConfig() {
  const configPath = cooldownWinState.configPath;
  cooldownWinConfig.version = meter.getMeterConfig().version;
  fs.writeFileSync(configPath, JSON.stringify(cooldownWinConfig, null, '  '));
}

export function resetCooldownWinConfig() {
  const configPath = cooldownWinState.configPath;
  fs.rmSync(configPath, {force : true});
}

export function setCooldownWinConfig(keys: string[], value: any) {
  try {
    if (keys[2] === 'warningSeconds') {
      const id = keys[1];
      if (keys.length !== 3 || keys[0] !== 'cooldowns' || !warningOptions.includes(value) ||
          !barConfigs().some(c => c.id === id)) return false;
      const entry = cooldownWinConfig.cooldowns[id];
      const previous = entry.warningSeconds;
      entry.warningSeconds = value;
      try { saveCooldownWinConfig(); } catch (err) { entry.warningSeconds = previous; throw err; }
      if (isWindowValid(window)) window.webContents.send('onAppData', 'buffWarning', {id, value});
      return true;
    }
    let obj = cooldownWinConfig;
    for (const i in keys) {
      const k = keys[i];
      if (obj[k] == undefined && i != keys.length - 1) {
        obj[k] = {};
      }
      if (i == keys.length - 1) {
        obj[k] = value;
      } else {
        obj = obj[k];
      }
    }

    saveCooldownWinConfig();
    if (keys[0] == 'statWindowConfig') {
      updateStatWindow();
    } else if (keys[0] == 'mechHelper') {
      updateMechHelperConfig(cooldownWinConfig.mechHelper);
    } else {
      sendCooldownWinContent();
    }
  } catch (err) {
    console.error(`failed to setCooldownWinConfig -- keys: ${JSON.stringify(keys)}`, err);
  }
}

function generateMiscSettings() {
  const windowFocusable = cooldownWinConfig.windowFocusable == true;
  return `
    <div class="tableSeparator"></div>
    <table class="settingTable">
      <thead><tr><th colspan=2 class="tdName">Others</th></tr></thead>
      <tbody class="singleRow">
        <td class="tdName">Window Focusable (Require Restart)</td>
        <td colspan=1><input type="checkbox" id="windowFocusable" ${
      windowFocusable ? 'checked' : ''}/><label for="windowFocusable"></label></td>
      </tbody>
    </table>`;
}

export function sendCooldownWinSettingContent(settingWin: BrowserWindow) {
  let cooldownCheckboxContent = '';

  const sortedConfigs = [];
  let defaultIndex = 0;
  for (const c of barConfigs()) {
    if (c.disable) continue;

    if (!cooldownWinConfig.cooldowns[c.id]) {
      cooldownWinConfig.cooldowns[c.id] = c;
    }

    if (isNaN(cooldownWinConfig.cooldowns[c.id].order))
      cooldownWinConfig.cooldowns[c.id].order = defaultIndex;
    defaultIndex++;
    sortedConfigs.push(c);
  }
  sortCooldownConfigs(sortedConfigs);

  for (const c of sortedConfigs) {
    const enabled = cooldownWinConfig.cooldowns[c.id] && cooldownWinConfig.cooldowns[c.id].enable;
    const id = `checkbox_${c.id}`;
    let settingName = c.settingName;

    try {
      const meterState = meter.getMeterState();
      const translated = !c.custom && meterState.translationTable.buff[settingName];
      settingName = translated ? translated : settingName;
    } catch {
    }

    const icon = c.custom ? `<button type="button" class="removeCustom" data-id="${c.id}" title="Remove from this preset">×</button>` : c.icon ? `<img class="tdSkillIcon" src="../../${c.icon}" />` : '';
    cooldownCheckboxContent += `
      <tr id="${c.id}">
        <td class="tdDragHandle">${TdDragHandleDiv}</td>
        <td class="tdSkillIcon"><div>${icon}</div></td>
        <td class="tdName"><div>${settingName}</div></td>
        <td><select class="buffWarning" data-id="${c.id}" aria-label="Expiry alert ${c.id}">
          ${warningOptions.map(sec => `<option value="${sec}"${sec === warningSeconds(c.id) ? ' selected' : ''}>${sec ? sec + 's' : 'Off'}</option>`).join('')}
        </select></td>
        <td><input type="checkbox" class="cooldownCheckbox" id="${id}" value="${c.id}" ${
        enabled ? 'checked' : ''} /><label for="${id}"></label></td>
      </tr>`;
  }

  let min, max;
  const scaleSliderName = 'Widget Size';
  min = 20;
  max = 100;
  const scaleSliderContent = `
    <tr>
      <td class="tdName" colspan=3><div>${scaleSliderName}</div></td>
      <td><input type="range" id="windowScale" min="${min}" max="${max}" value="${
      cooldownWinConfig.windowScale}">
    </tr>`;

  const radiusSliderName = 'Cooldown Circle Size';
  min = 37;
  max = DefaultCooldownWinConfig.radius;
  const radiusSliderContent = `
    <tr>
      <td class="tdName" colspan=3><div>${radiusSliderName}</div></td>
      <td><input type="range" id="circleRadius" min="${min}" max="${max}" value="${
      cooldownWinConfig.radius}">
    </tr>`;

  // TODO: migrate to unified settings.ts
  const statWindowSettings = generateStatWindowSettings();
  const miscSettings = generateMiscSettings();
  const mechHelperSettings = generateMechHelperSettings();
  const content = `
    <div class="settingTableWrapper">
      <table class="settingTable">
        <thead><tr><th colspan=4 class="tdName">Buff bar presets</th></tr></thead>
        <tbody class="singleRow">
        <tr><td colspan="4">
          <div class="buffPresets" role="group" aria-label="Buff bar presets">
            ${layoutSlots.map(slot => `<button type="button" data-slot="${slot}"
              aria-pressed="${slot === activeLayout()}">${safeLabel(profileName(slot))}</button>`).join('')}
          </div>
          <div class="profileTools" data-active="${activeLayout()}">
            <div><input maxlength="24" id="profileName" aria-label="Profile name" placeholder="Profile name">
            <button data-action="rename">Rename</button>
            <select id="copyTo" aria-label="Copy destination">${layoutSlots.filter(n => n !== activeLayout()).map(n => `<option value="${n}">${n} · ${safeLabel(profileName(n))}</option>`).join('')}</select>
            <button data-action="copy">Copy to</button></div>
            <div><button data-action="import">Import JSON</button><button data-action="export">Export JSON</button>
            <button data-action="reset">Reset profile</button><span role="status" id="profileStatus"></span></div>
          </div>
          <div class="presetHint">Expiry alerts add an orange ring. Cooldowns and Harmony waiting are excluded.</div>
        </td></tr>
        ${scaleSliderContent}
        ${radiusSliderContent}
        </tbody>
      </table>
      <table class="settingTable table-dragable" id="cooldownTable">
        <thead><tr class="warningHeader"><th colspan="3" class="tdName">Buff</th><th>Expiry alert</th><th>Show</th></tr></thead>
        <tbody class="singleRow">
        ${cooldownCheckboxContent}
        </tbody>
      </table>
      ${statWindowSettings}
      ${mechHelperSettings}
      ${miscSettings}
    </div>`;

  const result = {
    html : content,
    title : 'Cooldown Settings',
  };
  settingWin.webContents.send('onAppData', 'cooldownWinSettingContent', result);
}
