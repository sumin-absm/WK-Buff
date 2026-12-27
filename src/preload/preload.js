import {contextBridge, ipcRenderer, webUtils} from 'electron';

contextBridge.exposeInMainWorld('electronApi', {
  'windowReady' : () => ipcRenderer.invoke('windowReady'),
  'getAppData' : (what) => ipcRenderer.invoke('getAppData', what),
  'onAppData' : (callback) =>
      ipcRenderer.on('onAppData', (_event, what, data) => callback(what, data)),
  'downloadData' : () => ipcRenderer.invoke('downloadData'),
  'reloadConfig' : () => ipcRenderer.invoke('reloadConfig'),
  'processUploadFiles' : (file) => {
    ipcRenderer.invoke('processUploadFiles', webUtils.getPathForFile(file));
  },

  'openSetting' : () => ipcRenderer.invoke('openSetting'),
  'resizeWindow' : (x, y) => ipcRenderer.invoke('resizeWindow', x, y),
  'minimizeWindow' : () => ipcRenderer.invoke('minimizeWindow'),

  'openBreakdown' : (data) => ipcRenderer.invoke('openBreakdown', data),
  'onBreakdownData' : (callback) =>
      ipcRenderer.on('onBreakdownData', (_event, data) => callback(data)),

  'dirPicker' : () => ipcRenderer.invoke('dirPicker'),

  'saveConfigFile' : (data) => ipcRenderer.invoke('saveConfigFile', data),

  'renderEncounter' : (data) => ipcRenderer.invoke('renderEncounter', data),
  'renderPlayerBreakdown' : (data) => ipcRenderer.invoke('renderPlayerBreakdown', data),
  'setMeterConfig' : (key, value) => ipcRenderer.invoke('setMeterConfig', key, value),
  'setRenderedEncounter' : (data) => ipcRenderer.invoke('setRenderedEncounter', data),

  'endCurrentEncounter' : () => ipcRenderer.invoke('endCurrentEncounter'),
  'clearEncounters' : (bCurrentOnly) => ipcRenderer.invoke('clearEncounters', bCurrentOnly),

  'openCooldownWin' : () => ipcRenderer.invoke('openCooldownWin'),
  'openCooldownWinSetting' : () => ipcRenderer.invoke('openCooldownWinSetting'),
  'combatAction' : (command, key) => ipcRenderer.invoke('combatAction', command, key),
  'profileAction' : (action, value, slot) => ipcRenderer.invoke('profileAction', action, value, slot),
  'buffFinder' : (action, id, label) => ipcRenderer.invoke('buffFinder', action, id, label),
  'setCooldownWinConfig' : (key, value) => ipcRenderer.invoke('setCooldownWinConfig', key, value),
  'setCooldownWinState' : (key, value) => ipcRenderer.invoke('setCooldownWinState', key, value),
  'setStatWindowState' : (key, value) => ipcRenderer.invoke('setStatWindowState', key, value),
  'setMechHelperState' : (key, value) => ipcRenderer.invoke('setMechHelperState', key, value),

  'dummyModeToggle' : () => ipcRenderer.invoke('dummyModeToggle'),

  'onRenderMeter' : (callback) => ipcRenderer.on(
      'renderMeter',
      (_event, encounterStat, encounterId, currentEncounter) =>
          callback(encounterStat, encounterId, currentEncounter))
});
