import {localize, setLocalizationTable} from './localization';
import {resizeWindowHeight} from './resizeWindow';

const resizePadding = 20;

function setupToggleSwitch(inputId: string, keys: any, currentValue: boolean) {
  const e = $(`input#${inputId}`);
  e.on('change', () => {
    const v = e.is(':checked');
    window.electronApi.setCooldownWinConfig(keys, v);
  });
  e.prop('checked', currentValue);
}

function initialize(config) {
  $('.buffPresets button').on('click', function() {
    window.electronApi.setCooldownWinConfig(['activeLayout'], Number(this.dataset.slot));
  });
  // cooldown window config
  $('input.cooldownCheckbox').each((i, element) => {
    const e = $(element);
    const index = e.val();
    const currentValue = e.is(':checked');
    setupToggleSwitch(
        `checkbox_${index}`, [ 'cooldowns', index.toString(), 'enable' ], currentValue);
  });

  {
    const e = $('input#windowScale');
    e.on('input', () => {
      window.electronApi.setCooldownWinConfig([ 'windowScale' ], e.val());
    });
  }

  {
    const e = $('input#circleRadius');
    e.on('input', () => {
      window.electronApi.setCooldownWinConfig([ 'radius' ], e.val());
    });
  }

  // stat window config
  $('input.statWindowEnableCheckbox').each((i, element) => {
    const e = $(element);
    const index = e.val();
    const currentValue = e.is(':checked');
    setupToggleSwitch(
        `checkbox_${index}`, [ 'statWindowConfig', 'statWindowEnable' ], currentValue);
  });

  $('input.statCheckbox').each((i, element) => {
    const e = $(element);
    const index = e.val();
    const currentValue = e.is(':checked');
    setupToggleSwitch(
        `checkbox_${index}`, [ 'statWindowConfig', 'stats', index, 'enable' ], currentValue);
  });

  {
    const e = $('input#statFontSize');
    e.on('input', () => {
      window.electronApi.setCooldownWinConfig([ 'statWindowConfig', 'fontSize' ], e.val());
    });
  }

  $('input#mechHelpers3r3').each((i, element) => {
    const e = $(element);
    const index = e.val();
    const currentValue = e.is(':checked');
    setupToggleSwitch(`mechHelpers3r3`, [ 'mechHelper', 'enable' ], currentValue);
  });

  $('input#windowFocusable').each((i, element) => {
    const e = $(element);
    const index = e.val();
    const currentValue = e.is(':checked');
    setupToggleSwitch(`windowFocusable`, [ 'windowFocusable' ], currentValue);
  });
}

function setupTableDragHandles() {
  $('.tdDragHandle').mousedown(function(e) {
    var tr = $(e.target).closest('tr'), sy = e.pageY, drag;
    if ($(e.target).is('tr')) tr = $(e.target);
    var index = tr.index();
    $(tr).addClass('grabbed');
    function move(e) {
      if (!drag && Math.abs(e.pageY - sy) < 10) return;
      drag = true;
      tr.siblings().each(function() {
        var s = $(this), i = s.index(), y = s.offset().top;
        if (e.pageY >= y && e.pageY < y + s.outerHeight()) {
          if (i < tr.index())
            s.insertAfter(tr);
          else
            s.insertBefore(tr);

          updateTableOrder();
          return false;
        }
      });
    }
    function up(e) {
      if (drag && index != tr.index()) {
        drag = false;
      }
      $(document).unbind('mousemove', move).unbind('mouseup', up);
      $(tr).removeClass('grabbed');
    }
    $(document).mousemove(move).mouseup(up);
  });
}

function updateTableOrder() {
  $('.table-dragable#cooldownTable tr').each((i, element) => {
    const id = $(element).attr('id');
    if (id != undefined) {
      window.electronApi.setCooldownWinConfig([ 'cooldowns', id.toString(), 'order' ], i);
    }
  });

  $('.table-dragable#statTable tr').each((i, element) => {
    const id = $(element).attr('id');
    if (id != undefined) {
      window.electronApi.setCooldownWinConfig(
          [ 'statWindowConfig', 'stats', id.toString(), 'order' ], i);
    }
  });
}

export function cooldownWinSettingRenderMain() {
  window.electronApi.onAppData((what: string, data: any) => {
    if (what == 'localizationTable') {
      setLocalizationTable(data);
      localize();
    }

    if (what == 'appVersion') {
      $('.appVersion').text(data);
    }

    if (what == 'cooldownWinSettingContent') {
      $('#settingWindow > .settingTableWrapper').replaceWith(data.html);
      initialize();
      setupTableDragHandles();
      resizeWindowHeight(window, resizePadding, 800);
    }

    if (what == 'resize') {
      $('.mainWindow').css('max-height', `${data.h - 47}px`);
    }
  });
  window.electronApi.windowReady();
}
