import {setupCombat} from './combatRender';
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

function initialize() {
  const tools = document.querySelector<HTMLElement>('.profileTools')!;
  const slot = Number(tools.dataset.active);
  const name = document.querySelector<HTMLInputElement>('#profileName')!;
  name.value = document.querySelector('.buffPresets [aria-pressed="true"]')?.textContent ?? '';
  tools.querySelectorAll<HTMLButtonElement>('button').forEach(button => {
    button.onclick = async () => {
      const value = button.dataset.action === 'copy' ? Number($('#copyTo').val()) : name.value;
      const message = await window.electronApi.profileAction(button.dataset.action, value, slot);
      $('#profileStatus').text(message);
    };
  });
  $('select.buffWarning').on('change', async function() {
    const saved = await window.electronApi.setCooldownWinConfig(
        ['cooldowns', this.dataset.id, 'warningSeconds'], Number(this.value));
    if (!saved) {
      this.value = this.dataset.saved ?? this.querySelector('option[selected]').value;
      $('#profileStatus').text('Could not save alert.');
    } else this.dataset.saved = this.value;
  });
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
  $('.table-dragable#cooldownTable tbody tr').each((i, element) => {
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

function setupFinder() {
  const finder = document.querySelector<HTMLDetailsElement>('#finder')!;
  const list = document.getElementById('buffList')!;
  const input = (id:string) => document.getElementById(id) as HTMLInputElement;
  const status = document.getElementById('buffStatus')!;
  const filter = document.getElementById('buffFilter')!;
  const api = window.electronApi;
  let pending = false;
  let paused = false;
  async function refresh() {
    if (!finder.open || pending || paused) return;
    pending = true;
    try {
      const entries = await api.buffFinder('list');
      if (!entries || paused) return;
      const query = input('buffQuery').value.trim().toLowerCase();
      const activeOnly = filter.getAttribute('aria-pressed') === 'true';
      const rows = entries.filter(e => (!activeOnly || e.remaining !== 0) &&
          (e.id.includes(query) || e.name.toLowerCase().includes(query)));
      const scroll = list.scrollTop;
      const children = rows.map(e => {
        const row = document.createElement('button');
        row.type = 'button';
        row.disabled = e.known;
        const time = e.remaining < 0 ? 'ON' : e.remaining === 0 ? 'Ended' : (Math.ceil(e.remaining / 100) / 10).toFixed(1) + 's';
        for (const value of [e.id, e.name, '×' + e.stacks, time, e.known ? 'Linked' : 'Select']) {
          const cell = document.createElement('span');
          cell.textContent = value;
          row.append(cell);
        }
        row.onclick = () => {
          input('buffId').value = e.id;
          input('buffAlias').value = e.name.slice(0,24);
          status.textContent = '';
          input('buffAlias').select();
        };
        return row;
      });
      list.replaceChildren(...children);
      if (!rows.length) list.textContent = entries.length ? 'No matching buffs.' : 'Waiting for your character to receive a buff…';
      list.scrollTop = scroll;
    } finally { pending = false; }
  }
  list.onpointerdown = () => { paused = true; };
  window.addEventListener('pointerup', () => { paused = false; });
  window.addEventListener('pointercancel', () => { paused = false; });
  finder.ontoggle = () => { refresh(); resizeWindowHeight(window, resizePadding, 800); };
  input('buffQuery').oninput = refresh;
  filter.onclick = () => {
    filter.setAttribute('aria-pressed', String(filter.getAttribute('aria-pressed') !== 'true'));
    refresh();
  };
  document.getElementById('buffAdd')!.onsubmit = async e => {
    e.preventDefault();
    const id = input('buffId').value.trim();
    const error = await api.buffFinder('add', id, input('buffAlias').value);
    status.textContent = error || 'Added ' + id + ' to the current preset.';
    if (!error) {
      input('buffId').value = input('buffAlias').value = '';
      refresh();
    }
  };
  $('#settingWindow').on('click', '.removeCustom', async function() {
    const id = this.dataset.id;
    if (!window.confirm('Remove buff ' + id + ' from this preset?')) return;
    const error = await api.buffFinder('remove', id);
    if (error) window.alert(error);
    status.textContent = error || 'Removed ' + id + '.';
    refresh();
  });
  setInterval(refresh, 500);
}

export function cooldownWinSettingRenderMain() {
  setupCombat();
  setupFinder();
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
