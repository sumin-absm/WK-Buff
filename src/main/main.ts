import {app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, screen, shell, Tray} from 'electron';
import {exec} from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import {combatAction, finishCombat, profileName, profileAction, buffFinder, activeLayout, layoutSlots, switchLayout, cooldownWinInit, getCooldownWinBounds, resetCooldownWinConfig, resetOverlayPositions, sendCooldownWinSettingContent, setCooldownWinConfig, setCooldownWinState} from './cooldownWin';
import {cooldownWinMode} from './cooldownWinMode';
import {mechHelperInit, setMechHelperState} from './mechHelper';
// import {jp} from './locales/jp';
import {meter} from './meter';
import {meterHotkeyWebServer} from './meterHotkeyShim';
import {setStatWindowState, statWindowInit} from './statWindow';

const bUseEventReadable = true;

Number.prototype.clamp = function(min, max) {
  return Math.min(Math.max(this, min), max);
};

// TODO: localization
function getLocalizationTable(): {[key: string]: string} {
  return {};
  // return jp;
}

declare global {
  interface Window {
    electronApi?: any;
  }
}

const preloadPath = path.join(__dirname, '../preload/preload.js');

let meterWin: BrowserWindow;
let settingWin: BrowserWindow;
let cooldownWin: BrowserWindow;
let statWindow: BrowserWindow;
let mechHelperWin: BrowserWindow;
let cooldownWinSettingWin: BrowserWindow;
const breakdownData: {[key: number]: {title: string, html: string, meterState: any}} = {};
let pendingDirPicker = false;
let tray: Tray | undefined;
let checkingUpdates = false;

async function checkForUpdates() {
  if (checkingUpdates) return;
  checkingUpdates = true;
  try {
    const response = await fetch('https://api.github.com/repos/sumin-absm/WK-Buff/releases/latest', {
      signal : AbortSignal.timeout(10000),
      headers : {'User-Agent' : 'WK-Buff/' + app.getVersion()},
    });
    if (!response.ok) throw new Error('GitHub returned ' + response.status);
    const release = await response.json();
    const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(release.tag_name);
    if (!match) throw new Error('Unexpected release tag');
    const current = app.getVersion().split('.').map(Number);
    const latest = match.slice(1).map(Number);
    const index = latest.findIndex((part, i) => part !== current[i]);
    const available = index >= 0 && latest[index] > current[index];
    const result = await dialog.showMessageBox({
      type : 'info', title : 'WK-Buff',
      message : available ? 'WK-Buff ' + release.tag_name + ' is available.' : 'WK-Buff is up to date.',
      detail : 'Installed version: ' + app.getVersion(),
      buttons : available ? ['View release', 'Later'] : ['OK'],
      cancelId : available ? 1 : 0,
    });
    if (available && result.response === 0) {
      await shell.openExternal('https://github.com/sumin-absm/WK-Buff/releases/tag/' + release.tag_name);
    }
  } catch (error) {
    console.error('Update check failed', error);
    await dialog.showMessageBox({type : 'warning', title : 'WK-Buff',
      message : 'Could not reach the GitHub release. Please try again later.'});
  } finally {
    checkingUpdates = false;
  }
}

function showOverlaySettings() {
  if (!isWindowValid(cooldownWin)) return;
  if (!isWindowValid(cooldownWinSettingWin)) {
    void openCooldownWinSetting();
    return;
  }
  if (cooldownWinSettingWin.isMinimized()) cooldownWinSettingWin.restore();
  cooldownWinSettingWin.show();
  cooldownWinSettingWin.focus();
}

function createOverlayTray() {
  const icon = nativeImage.createFromPath(path.join(app.getAppPath(), 'assets/sr/cls_windknight.png'));
  tray = new Tray(icon.resize({width : 24, height : 24}));
  tray.setToolTip('WK-Buff v' + app.getVersion());
  refreshTrayMenu();
  tray.on('double-click', showOverlaySettings);
  app.on('will-quit', () => tray?.destroy());
}

function selectPreset(slot: number) {
  try {
    if (switchLayout(slot) && isWindowValid(cooldownWinSettingWin)) {
      sendCooldownWinSettingContent(cooldownWinSettingWin);
    }
  } catch (error) {
    console.error(error);
    dialog.showErrorBox('WK-Buff', 'Could not switch presets. Check your settings file and folder permissions.');
  }
  refreshTrayMenu();
}

function refreshTrayMenu() {
  tray?.setContextMenu(Menu.buildFromTemplate([
    {label : 'Settings', click : showOverlaySettings},
    {label : 'Buff bar presets', submenu : layoutSlots.map(slot => ({
      label : profileName(slot).replaceAll('&', '&&'), type : 'radio' as const, checked : activeLayout() === slot,
      click : () => selectPreset(slot),
    }))},
    {label : 'Reset window positions', click : () => {
      resetOverlayPositions(cooldownWin, statWindow);
      if (isWindowValid(cooldownWinSettingWin)) cooldownWinSettingWin.center();
    }},
    {label : 'Check for updates', click : checkForUpdates},
    {type : 'separator'},
    {label : 'Exit WK-Buff', click : () => app.quit()},
  ]));
}

const bDebugEnabled = (!app.isPackaged && app.commandLine.hasSwitch('debug'));
const bNoMeterWindow = cooldownWinMode;

const windowFocusable = getWindowFocusableSetting();

function getWindowFocusableSetting() {
  const configPath = path.join(getAppInstalledPath(), 'cooldownWinConfig.json');
  if (fs.existsSync(configPath)) {
    const tmpConfig = JSON.parse(fs.readFileSync(configPath).toString())
    return tmpConfig.windowFocusable == true;
  }
  return false;
}

export function isWindowValid(w: BrowserWindow) {
  return w && !w.isDestroyed();
}

const windowReadyPromises = {};
const windows = {};
let windowAutoNameId = 1;
function createPromiseForWindowReady(w, windowName = undefined) {
  windowReadyPromises[`${w.webContents.id}`] = {};
  const p = new Promise((r) => {
    windowReadyPromises[`${w.webContents.id}`].resolve = r;
  });
  windowReadyPromises[`${w.webContents.id}`].promise = p;

  // register on resize
  w.on('resize', () => {
    const [width, height] = w.getSize();
    w.webContents.send('onAppData', 'resize', {w : width, h : height});
  });

  if (windowName == undefined) {
    windowName = `autoNameWin_${windowAutoNameId}`;
    windowAutoNameId++;
  }
  windows[windowName] = w;
}

export async function waitForWindowReady(id) {
  if (windowReadyPromises[`${id}`] && windowReadyPromises[`${id}`].promise) {
    await windowReadyPromises[`${id}`].promise;
  }
}

function rendererFilePath(file: string) {
  return path.join(__dirname, '..', 'renderer', file);
}

export async function openCooldownWin(bReset = false) {
  if (bReset) {
    resetCooldownWinConfig();
    if (isWindowValid(cooldownWin)) {
      cooldownWin.close();
      cooldownWin = undefined;
    }
  }

  if (isWindowValid(cooldownWin)) {
    cooldownWin.close();
    return;
  }

  const w = new BrowserWindow({
    webPreferences : {
      preload : preloadPath,
      sandbox : false,
      devTools : !app.isPackaged,
    },
    frame : false,
    width : 1200,
    // Two 100px rows, a 10px gap, and padding at the largest widget size.
    height : 240,
    resizable : false,
    transparent : true,
    focusable : windowFocusable,
    // autoHideMenuBar : true,
    // titlebarStyle : 'hidden',
  });

  // w.setMinimumSize(375, 140);
  // w.setMaximumSize(800, 1080);
  w.setAlwaysOnTop(true, 'normal');
  w.loadFile(rendererFilePath('cooldownWindow.html'));

  // w.setIgnoreMouseEvents(true, {forward : true});
  cooldownWin = w;
  createPromiseForWindowReady(w, 'cooldownWin');

  cooldownWin.on('close', () => {
    closeAllWin([ cooldownWin, statWindow, cooldownWinSettingWin ]);
    if (bNoMeterWindow) {
      closeAllWin(windows);
    }
  });

  // w.webContents.openDevTools();

  await waitForWindowReady(cooldownWin.webContents.id);
  cooldownWinInit(cooldownWin);
}

let closeWinInProgress = false;
function closeAllWin(allWindows) {
  if (closeWinInProgress) return;

  closeWinInProgress = true;
  for (const i of Object.keys(allWindows)) {
    if (isWindowValid(allWindows[i])) {
      allWindows[i].close();
    }
  }
  closeWinInProgress = false;
}

export async function openStatWindow(bReset = false) {
  if (bReset) {
    resetCooldownWinConfig();
    if (isWindowValid(statWindow)) {
      statWindow.close();
      statWindow = undefined;
    }
  }

  if (isWindowValid(statWindow)) {
    statWindow.close();
    return;
  }

  const width = 300;
  const height = 500;
  const w = new BrowserWindow({
    webPreferences : {
      preload : preloadPath,
      sandbox : false,
      devTools : !app.isPackaged,
    },
    frame : false,
    width : width,
    height : height,
    resizable : false,
    transparent : true,
    focusable : windowFocusable,
  });

  w.setAlwaysOnTop(true, 'normal');
  w.loadFile(rendererFilePath('statWindow.html'));

  statWindow = w;
  createPromiseForWindowReady(w, 'statWindow');

  await waitForWindowReady(statWindow.webContents.id);
  statWindowInit(statWindow);
}

export async function openMechHelper() {
  if (isWindowValid(mechHelperWin)) {
    mechHelperWin.close();
    return;
  }

  const width = 500;
  const height = 500;
  const w = new BrowserWindow({
    webPreferences : {
      preload : preloadPath,
      sandbox : false,
      devTools : !app.isPackaged,
    },
    frame : false,
    width : width,
    height : height,
    resizable : false,
    transparent : true,
    focusable : windowFocusable,
  });

  w.setAlwaysOnTop(true, 'normal');
  w.loadFile(rendererFilePath('mechHelper.html'));

  mechHelperWin = w;
  createPromiseForWindowReady(w, 'mechHelperWin');

  await waitForWindowReady(mechHelperWin.webContents.id);
  mechHelperInit(mechHelperWin);
}


function noMeterWindowMode() {
  const appVersionStr = `${app.getName()}-${app.getVersion()}`;
  const options = {
    'version' : appVersionStr,
    'argv' : process.argv,
    'bDebugEnabled' : bDebugEnabled,
    'bNoMeterWindow' : bNoMeterWindow,
    'meterConfigPath' : app.commandLine.getSwitchValue('meterConfigPath'),
    'bUseEventReadable' : bUseEventReadable,
  };
  meter.run(null, options).then(async () => {
    await openCooldownWin();
    if (isWindowValid(cooldownWin)) createOverlayTray();
  });
}

const createWindow = () => {
  if (bNoMeterWindow) {
    return;
  }

  meterWin = new BrowserWindow({
    webPreferences : {
      preload : preloadPath,
      sandbox : false,
      devTools : !app.isPackaged,
    },
    frame : false,
    width : 540,
    height : 310,
    resizable : true,
    // autoHideMenuBar : true,
    // titlebarStyle : 'hidden',
    // transparent : true,
  });

  meterWin.setMinimumSize(375, 140);
  meterWin.setMaximumSize(800, 1080);
  meterWin.setPosition(0, 0);
  meterWin.setAlwaysOnTop(true, 'normal');
  createPromiseForWindowReady(meterWin, 'meterWin');

  meterWin.on('close', () => closeAllWin(windows));

  meterWin.loadFile(rendererFilePath('index.html'));
};

export function getAppInstalledPath() {
  let appInstalledPath = path.resolve(app.getAppPath());
  if (app.isPackaged) {
    appInstalledPath = path.resolve(app.getAppPath(), '../..');
  }
  return appInstalledPath;
}

function getPositionNextToWin(win, width: number = 100, boundsOverride: any = undefined) {
  let x, y;
  if (isWindowValid(win)) {
    let [winX, winY] = win.getPosition();
    let [w, h] = win.getSize();
    if (boundsOverride != undefined) {
      [winX, winY, w, h] = boundsOverride;
    }
    x = winX;
    y = winY;

    // always on the right
    x += w;

    // if (x - width < 0) {
    //   x += w;
    // } else {
    //   x -= width;
    // }
  }
  return [ x, y ];
}

function reloadConfig() {
  app.relaunch();
  app.exit();
}

function sendAppVersion(win, appName = app.getName()) {
  if (!isWindowValid(win)) return;

  const appVersionStr = `${appName}-${app.getVersion()}`;
  win.webContents.send('onAppData', 'appVersion', appVersionStr);
}

function adjustWindowPositionAgainstDisplay(win) {
  // move window if it doesn't fit in display
  const [x, y] = win.getPosition();
  const [w, h] = win.getSize();
  const displays = screen.getAllDisplays();

  const currentDisplay = displays.find((display) => {
    const xmin = display.bounds.x;
    const xmax = display.bounds.width;
    const ymin = display.bounds.y;
    const ymax = display.bounds.height;
    return x.clamp(xmin, xmax) == x && y.clamp(ymin, ymax) == y;
  });
  const {width, height} = currentDisplay.workAreaSize;

  const newX = x;
  let newY = y;

  // only adjust y
  if (y + h > height) {
    newY = height - h;
    newY = newY.clamp(0, y);
  }
  if (newY != y) {
    win.setPosition(newX, newY);
  }
}

function resizeWindow(event: Electron.IpcMainInvokeEvent, w: number, h: number) {
  const win = BrowserWindow.fromId(event.sender.id);
  if (!win) {
    console.error(`resizeWindow no win, id: ${event.sender.id}`);
    return;
  }
  const [oldW, oldH] = win.getSize();
  const newW = Math.round(w == -1 ? oldW : w);
  const newH = Math.round(h == -1 ? oldH : h);
  if (newW != oldW || newH != oldH) {
    win.setSize(newW, newH);
  }

  adjustWindowPositionAgainstDisplay(win);
}

async function startApp() {
  // bytecode plugin needs sandbox disable
  // app.enableSandbox();

  await app.whenReady();
  ipcMain.handle('windowReady', (event: Electron.IpcMainInvokeEvent) => {
    const id = event.sender.id;

    event.sender.send('onAppData', 'localizationTable', getLocalizationTable());

    if (isWindowValid(meterWin) && id == meterWin.webContents.id) {
      if (app.commandLine.hasSwitch('devtool')) {
        meterWin.webContents.openDevTools();
      }
      const appVersionStr = `${app.getName()}-${app.getVersion()}`;
      sendAppVersion(meterWin);
      const options = {
        'version' : appVersionStr,
        'argv' : process.argv,
        'bDebugEnabled' : bDebugEnabled,
        'bNoMeterWindow' : bNoMeterWindow,
        'meterConfigPath' : app.commandLine.getSwitchValue('meterConfigPath'),
        'bUseEventReadable' : bUseEventReadable,
      };
      meter.run(meterWin, options).then(() => {
        if (meter.shouldStartMeterHotkey()) {
          startMeterHotkey();
        }
      });
      return;
    }

    if (breakdownData[id]) {
      event.sender.send('onBreakdownData', breakdownData[id]);
      delete breakdownData[id];
    }

    try {
      if (id == settingWin.webContents.id) {
        settingWin.webContents.send('onAppData', 'meterConfig', meter.getMeterConfig());
        settingWin.webContents.send('onAppData', 'bDebugEnabled', bDebugEnabled);
      }
    } catch {
    }

    if (windowReadyPromises[`${id}`] && windowReadyPromises[`${id}`].resolve) {
      windowReadyPromises[`${id}`].resolve();
    }
  });

  ipcMain.handle('downloadData', () => meter.downloadData());
  ipcMain.handle('processUploadFiles', (_event, filepath) => {meter.processUploadFiles(filepath)});

  ipcMain.handle('getAppData', (_event, what) => {
    if (what == 'debugButton') {
      meterWin.webContents.send('onAppData', what, bDebugEnabled);
    }
  });

  ipcMain.handle('resizeWindow', (event, w, h) => resizeWindow(event, w, h));

  ipcMain.handle('minimizeWindow', (event: Electron.IpcMainInvokeEvent) => {
    const win = BrowserWindow.fromId(event.sender.id);
    if (win) {
      win.minimize();
    }
  });

  ipcMain.handle('openSetting', () => {
    if (!isWindowValid(settingWin)) {
      const width = 700;
      const height = 500;
      settingWin = new BrowserWindow({
        webPreferences : {
          preload : preloadPath,
          sandbox : false,
          devTools : !app.isPackaged,
        },
        frame : false,
        width : width,
        height : height,
        resizable : true,
      });

      const [x, y] = getPositionNextToWin(meterWin, width);
      if (!isNaN(x) && !isNaN(y)) {
        settingWin.setPosition(x, y);
      }
      createPromiseForWindowReady(settingWin, 'settingWin');

      settingWin.loadFile(rendererFilePath('setting.html'));
    } else {
      settingWin.close();
    }
  });

  ipcMain.handle('dirPicker', async (event) => {
    if (pendingDirPicker) {
      return;
    }
    pendingDirPicker = true;
    const result = await dialog.showOpenDialog(meterWin, {properties : [ 'openDirectory' ]});
    pendingDirPicker = false;
    if (!result.canceled && result.filePaths[0]) {
      event.sender.send('onAppData', 'dirPicker', result.filePaths[0]);
    }
  });

  ipcMain.handle('renderEncounter', (event, data) => meter.renderEncounter(data));
  ipcMain.handle('renderPlayerBreakdown', (event, data) => meter.renderPlayerBreakdown(data));

  ipcMain.handle('setRenderedEncounter', (event, data: number) => meter.setRenderedEncounter(data));

  ipcMain.handle('setMeterConfig', (event, key, value) => meter.setMeterConfig(key, value));

  ipcMain.handle('endCurrentEncounter', () => meter.endCurrentEncounter());
  ipcMain.handle('clearEncounters', (event, data: boolean) => meter.clearEncounters(data));

  ipcMain.handle('dummyModeToggle', () => meter.dummyModeToggle());

  ipcMain.handle('reloadConfig', () => reloadConfig());

  app.on('before-quit', finishCombat);
  ipcMain.handle('combatAction', (event, command, key) => {
    if (!isWindowValid(cooldownWinSettingWin) || event.sender !== cooldownWinSettingWin.webContents) return;
    return combatAction(command, key);
  });
  ipcMain.handle('profileAction', (event, action, value, slot) => {
    const win = cooldownWinSettingWin;
    if (!isWindowValid(win) || event.sender !== win.webContents) return;
    try {
      const message = profileAction(win, action, value, slot);
      if (message !== 'Cancelled' && action !== 'export') {
        refreshTrayMenu();
        sendCooldownWinSettingContent(win);
      }
      return message;
    } catch (error) {
      return error instanceof SyntaxError ? 'Invalid JSON.' : String(error.message);
    }
  });
  ipcMain.handle('buffFinder', (event, action, id, label) => {
    if (!isWindowValid(cooldownWinSettingWin) || event.sender !== cooldownWinSettingWin.webContents) return;
    const result = buffFinder(action, id, label);
    if (result === '') sendCooldownWinSettingContent(cooldownWinSettingWin);
    return result;
  });
  ipcMain.handle('setCooldownWinConfig', (event, key, value) => {
    if (key[0] === 'activeLayout') return selectPreset(value);
    return setCooldownWinConfig(key, value);
  });
  ipcMain.handle('setCooldownWinState', (event, key, value) => setCooldownWinState(key, value));
  ipcMain.handle('setStatWindowState', (event, key, value) => setStatWindowState(key, value));
  ipcMain.handle('setMechHelperState', (event, key, value) => setMechHelperState(key, value));
  ipcMain.handle('openCooldownWinSetting', () => openCooldownWinSetting());
  ipcMain.handle('openCooldownWin', () => openCooldownWin());

  createWindow();
  if (bNoMeterWindow) {
    noMeterWindowMode();
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit()
    }
  });
}

export function openBreakdown(data: {title: string, html: string, meterState: any}) {
  const width = 1280;
  const height = 800;
  const bdWin = new BrowserWindow({
    webPreferences : {
      preload : preloadPath,
      sandbox : false,
      devTools : !app.isPackaged,
    },
    frame : false,
    width : width,
    height : height,
    resizable : true,
  });

  const id = bdWin.webContents.id;
  breakdownData[id] = data;
  bdWin.loadFile(rendererFilePath('breakdown.html'));
  const [x, y] = getPositionNextToWin(meterWin, width);
  if (!isNaN(x) && !isNaN(y)) {
    bdWin.setPosition(x, y);
  }
  createPromiseForWindowReady(bdWin);

  waitForWindowReady(bdWin.webContents.id).then(() => {
    sendAppVersion(bdWin);
  });
}

async function openCooldownWinSetting() {
  if (!isWindowValid(cooldownWinSettingWin)) {
    const width = 600;
    const height = 500;
    cooldownWinSettingWin = new BrowserWindow({
      webPreferences : {
        preload : preloadPath,
        sandbox : false,
        devTools : !app.isPackaged,
      },
      frame : false,
      width : width,
      height : height,
      resizable : true,
    });

    const [x, y] = getPositionNextToWin(cooldownWin, width, getCooldownWinBounds());
    if (Number.isFinite(x) && Number.isFinite(y)) {
      const area = screen.getDisplayNearestPoint({x, y}).workArea;
      cooldownWinSettingWin.setPosition(
          Math.max(area.x, Math.min(x, area.x + area.width - width)),
          Math.max(area.y, Math.min(y, area.y + area.height - height)));
    }
    createPromiseForWindowReady(cooldownWinSettingWin, 'cooldownWinSettingWin');

    cooldownWinSettingWin.loadFile(rendererFilePath('cooldownWinSetting.html'));

    await waitForWindowReady(cooldownWinSettingWin.webContents.id);
    sendCooldownWinSettingContent(cooldownWinSettingWin);

    sendAppVersion(cooldownWinSettingWin);

  } else {
    cooldownWinSettingWin.close();
  }
}

function runExeIfNotRunning(exePath, cmd) {
  if (fs.existsSync(exePath)) {
    try {
      console.log(`starting ${exePath}`);
      exec(cmd);
    } catch (e) {
    }
  } else {
    console.log(`cannot find exe ${exePath}`);
  }
}

import {MeterHotkeyHash} from './meterHotkeyHash';
async function checkMeterHotkeyHash(filepath) {
  try {
    const hash = crypto.createHash('sha256');
    const rs = fs.createReadStream(filepath);
    for await (const chunk of rs) {
      hash.update(chunk);
    }
    return hash.digest('hex') == MeterHotkeyHash;
  } catch (error) {
    console.error(`Error while calculating hash on ${filepath}:`, error);
    return false;
  }
}

async function startMeterHotkey() {
  const exe = 'MeterHotkey.exe';
  const exePath = path.join(process.cwd(), exe);
  if (await checkMeterHotkeyHash(exePath)) {
    // const cmd = `{} -m {}`;
    const execArr = process.execPath.split(path.sep);
    const ownExe = execArr[execArr.length - 1];
    const cmd = `${exePath} -m ${ownExe}`;
    console.log(`launching MeterHotkey: ${cmd}`);
    runExeIfNotRunning(exePath, cmd);
    meterHotkeyWebServer();
  } else {
    console.log(`MeterHotkey hash mismatch, not starting ${exePath}`);
  }
}

// console.log(`NODE MODULE VERSION: ${process.versions.modules}`);  // 139

if (bNoMeterWindow && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  if (bNoMeterWindow) app.on('second-instance', showOverlaySettings);
  startApp();
}
