import {localize, setLocalizationTable} from './localization';
import {resizeWindowHeight} from './resizeWindow';
let cachedMeterConfig: MeterConfig = {};

const resizePadding = 20;

function setupDownloadUpload() {
  $('.download').on('click', (e) => {
    e.stopPropagation();
    e.preventDefault();
    window.electronApi.downloadData()
  });

  $('.upload').html('Upload');
  $('.upload').on('dragenter', function(e) {
    e.stopPropagation();
    e.preventDefault();
    $('.upload').html('Drop');
  });
  $('.upload').on('dragover', function(e) {
    e.stopPropagation();
    e.preventDefault();
    $('.upload').html('Drop');
  });
  $('.upload').on('drop', function(e) {
    e.stopPropagation();
    e.preventDefault();
    $('.upload').html('Upload');

    const files = e.originalEvent.dataTransfer.files;
    if (files.length == 1) {
      window.electronApi.processUploadFiles(files[0]);
    }
  });
}

function setupReloadConfig() {
  $('.reloadConfig ').on('click', (e) => {
    e.stopPropagation();
    e.preventDefault();
    window.electronApi.reloadConfig()
  });
}

function setupToggleSwitch(inputId: string, propertyName: string, currentValue: boolean) {
  const e = $(`input#${inputId}`);
  e.on('change', () => {
    const v = e.is(':checked');
    window.electronApi.setMeterConfig(propertyName, v);
  });
  e.prop('checked', currentValue);
}

function setupEndCombatTimeout(defaultValue: number = 20) {
  const e = $('input#endCombatTimeout');
  e.on('input', () => {
    let v = Number(e.val());
    if (!isNaN(v)) {
      v = Math.floor(v * 1000);
      window.electronApi.setMeterConfig('endCombatTimeout', v);
    }
  });
  e.val(defaultValue);
}

function setupGameLocation(defaultValue: string = '') {
  $('.gameLocationPicker').on('click', (e) => {
    e.stopPropagation();
    e.preventDefault();
    window.electronApi.dirPicker();
  });
  $('.gameLocationText').val(defaultValue);
}

function setupDebugSettings() {
  setupToggleSwitch('showSelfFirst', 'showSelfFirst', cachedMeterConfig.showSelfFirst);

  const setup = (e, id) => {
    e.on('input', () => {
      const v = Number(e.val());
      if (!isNaN(v)) {
        window.electronApi.setMeterConfig(id, v);
      }
    });
    if (cachedMeterConfig[id]) {
      e.val(cachedMeterConfig[id]);
    }
  };
  setup($('input#debugPrintBuffOfPlayer'), 'debugPrintBuffOfPlayer');
  setup($('input#debugPrintBuffOfBuffId'), 'debugPrintBuffOfBuffId');
}

function enableDebugSettings(enable) {
  $('.debugSettings').css('display', enable ? 'table-row' : 'none');
  resizeWindowHeight(window, resizePadding);
}

export function settingRenderMain() {
  setupDownloadUpload();
  setupReloadConfig();

  window.electronApi.onAppData((what: string, data: any) => {
    if (what == 'localizationTable') {
      setLocalizationTable(data);
      localize();
    }

    if (what == 'dirPicker') {
      $('.gameLocationText').val(data);
      window.electronApi.setMeterConfig('gameLocation', data);
      setupGameLocation(data);
    }

    if (what == 'meterConfig') {
      cachedMeterConfig = data;
      setupToggleSwitch('hideNames', 'hideNames', cachedMeterConfig.hideNames);
      setupToggleSwitch(
          'disableMeterHotkey', 'disableMeterHotkey', cachedMeterConfig.disableMeterHotkey);
      setupEndCombatTimeout(cachedMeterConfig.endCombatTimeout / 1000);

      setupToggleSwitch('resetCooldownWin', 'resetCooldownWin', cachedMeterConfig.resetCooldownWin);
      setupToggleSwitch('hideEnemyList', 'hideEnemyList', cachedMeterConfig.hideEnemyList);

      setupToggleSwitch(
          'srShowSeasonLevel', 'srShowSeasonLevel', cachedMeterConfig.srShowSeasonLevel);
      setupToggleSwitch(
          'srShowSeasonStrength', 'srShowSeasonStrength', cachedMeterConfig.srShowSeasonStrength);

      setupDebugSettings();

      // setupGameLocation(cachedMeterConfig.gameLocation);
    }

    if (what == 'bDebugEnabled') {
      enableDebugSettings(data);
    }
  });
  window.electronApi.windowReady();
  resizeWindowHeight(window, resizePadding);
}
