import {showExpiryAlert} from './expiryAlert';
import {
  perfectHarmonyActiveId, perfectHarmonyWaitingId, phantomArrowResetId, phantomArrowStackId, statSymphonyBuffs,
  type TimedBuff, type TimedBuffSnapshot,
} from '../main/games/sr/timedBuffs';

type TimerView = {
  id: string;
  circle: SVGCircleElement;
  text: HTMLElement;
  circumference: number;
  prefix: string;
  tile: Element | null;
  stack?: HTMLElement | null;
};

let state = {};
let renderTickInterval = undefined;
let timerViews: TimerView[] = [];
let timedBuffs: TimedBuffSnapshot = {timers : {}};
let statSymphonyStackView: HTMLElement | null = null;
let phantomArrowStackView: HTMLElement | null = null;

Number.prototype.clamp =
    function(min, max) {
  return Math.min(Math.max(this, min), max);
}

function getCircle(id) {
  const e = $(`circle.circle_animation${id ? '#' + id : ''}`);
  if (e.length == 0) return undefined;
  return e;
}

const updateIntervalMs = 1000 / 30;

function createTimerView(id: string, textId: string, prefix = ''): TimerView {
  const circle = document.querySelector<SVGCircleElement>(`[id="${id}"].timedBuffProgress`);
  const text = document.getElementById(textId);
  const circumference = 2 * Math.PI * circle.r.baseVal.value;
  circle.style.strokeDasharray = String(circumference);
  return {id, circle, text, circumference, prefix, tile:prefix ? null : circle.closest('.cooldownContainer'), stack:document.getElementById('customStack_' + id)};
}

function updateTimerView(view: TimerView, timer: TimedBuff | undefined, now: number) {
  const remaining = timer && timer.endTime > now ? timer.endTime - now :
      (timer?.hasUntimedEffect ? Infinity : 0);
  if (view.tile) {
    const waiting = view.id === perfectHarmonyWaitingId && view.circle.classList.contains('perfectHarmonyWaiting');
    view.tile.classList.toggle('expiring', showExpiryAlert(remaining, state.configs[view.id]?.warningSeconds, waiting));
  }
  const hasCountdown = Number.isFinite(remaining);
  const fraction = remaining > 0 ? (hasCountdown ? Math.min(1, remaining / timer.duration) : 1) : 0;
  view.circle.style.strokeDashoffset = String(view.circumference * (1 - fraction));
  view.circle.style.visibility = fraction > 0 ? 'visible' : 'hidden';
  const timeText = hasCountdown ? `${(Math.ceil(remaining / 100) / 10).toFixed(1)}s` : 'ON';
  const label = remaining > 0 ? `${view.prefix}${timer.estimated ? '~' : ''}${timeText}` : '';
  if (view.stack) {
    const count = remaining > 0 ? '×' + (timer?.stacks ?? 1) : '';
    if (view.stack.textContent !== count) view.stack.textContent = count;
  }
  if (view.text.textContent !== label) view.text.textContent = label;
}

function updateTimedBuffViews(now: number) {
  for (const view of timerViews) {
    let timer = timedBuffs.timers[view.id];
    if (view.id === perfectHarmonyWaitingId) {
      const active = timedBuffs.timers[perfectHarmonyActiveId];
      const isActive = active && (active.endTime > now || active.hasUntimedEffect);
      view.circle.classList.toggle('perfectHarmonyWaiting', !isActive);
      if (isActive) timer = active;
    }
    if (view.id === phantomArrowResetId) {
      const stack = timedBuffs.timers[phantomArrowStackId];
      const stacks = timer?.endTime > now && stack?.endTime !== 0 ? stack?.stacks ?? 0 : 0;
      const label = String(stacks);
      if (phantomArrowStackView && phantomArrowStackView.textContent !== label) phantomArrowStackView.textContent = label;
    }
    updateTimerView(view, timer, now);
  }
  if (!statSymphonyStackView) return;
  const stacks = timedBuffs.statSymphonyStacks ??
      statSymphonyBuffs.filter(({id}) => timedBuffs.timers[id]?.endTime > now).length;
  const text = `${stacks}/${statSymphonyBuffs.length}`;
  if (statSymphonyStackView.textContent !== text) statSymphonyStackView.textContent = text;
}

function updateText(id, content) {
  if (state.cds[id].content != content) {
    $(`#${id}_text`).html(content);
    state.cds[id].content = content;
  }
}

function updateProgress(id) {
  const c = state.circles[id];
  if (!c || isNaN(c.duration)) return;

  const duration = c.duration;
  const count = duration / updateIntervalMs;
  let timeLeft = c.endTime - Date.now();
  timeLeft = timeLeft.clamp(0, duration);

  let i = Math.round((duration - timeLeft) * count / duration);
  i = i.clamp(0, count);
  c.progress = i;
  c.count = count;
}

/*
function start(parentId) {
  if (!getCircle(parentId)) return;

  const idsToUpdate = state.cds[parentId].idsToUpdate;
  for (const i in idsToUpdate) {
    const circle = getCircle(i);
    if (!circle) continue;

    circle.css(
        'stroke-dashoffset',
        state.circles[i].initialOffset -
            (1 * (state.circles[i].initialOffset / state.circles[i].count)));
  }
}
*/

function setupRenderTick() {
  if (renderTickInterval) {
    clearInterval(renderTickInterval);
  }

  renderTickInterval = setInterval(() => {
    const now = Date.now();
    updateTimedBuffViews(now);
    for (const parentId of Object.keys(state.cds)) {
      if (!getCircle(parentId)) continue;
      if (!state.cds[parentId]) continue;
      const idsToUpdate = state.cds[parentId].idsToUpdate;
      if (!idsToUpdate) continue;

      for (const i in idsToUpdate) {
        updateProgress(i);
      }

      const tracked = state.circles[parentId];
      state.cds[parentId].tile?.classList.toggle('expiring',
          showExpiryAlert(tracked?.duration > 0 ? tracked.endTime - now : 0, state.configs[parentId].warningSeconds));
      const resetTextOnTimeoutId = state.configs[parentId].resetTextOnTimeoutId;
      if (state.circles[resetTextOnTimeoutId] && state.circles[resetTextOnTimeoutId].endTime &&
          now > state.circles[resetTextOnTimeoutId].endTime) {
        const text = state.cds[parentId].defaultName ? state.cds[parentId].defaultName : '';
        state.circles[resetTextOnTimeoutId].endTime = 0;
        updateText(parentId, text);
      }

      for (const i in idsToUpdate) {
        const c = state.circles[i];
        const circle = getCircle(i);


        if (!c || !circle) continue;
        if (isNaN(c.progress) || isNaN(c.count)) continue;

        if (c.progress >= c.count) {
          // clearInterval(interval);
          // reset it to 0%
          circle.css('stroke-dashoffset', 0);
          // if (cooldowns[id].defaultName != undefined) {
          //   updateText(id, cooldowns[id].defaultName);
          // }
        } else {
          const value = c.initialOffset - ((c.progress + 1) * (c.initialOffset / c.count));
          circle.css('stroke-dashoffset', value);
        }
      }
    }
  }, updateIntervalMs);
}

let sideButtonTimeout;
function initialize(data) {
  state = {
    cds : {},
    circles : {},
    configs : data.configs,
  };
  timerViews = [];
  statSymphonyStackView = document.getElementById('statSymphonyStacks');
  phantomArrowStackView = document.getElementById('phantomArrowStacks');
  for (const parentId of Object.keys(data.configs)) {
    const c = data.configs[parentId];
    if (c.timerLabel) {
      timerViews.push(createTimerView(c.id, `${c.id}_text`));
      if (c.rechargeId) {
        timerViews.push(createTimerView(c.rechargeId, `${c.id}_recharge`, 'CD '));
      }
      continue;
    }
    state.cds[c.id] = {
      tile : document.getElementById(c.id)?.closest('.cooldownContainer'),
      idsToUpdate : {},
    };
    // use a dict to track buffIdWatchList
    const idsToUpdate = state.cds[c.id].idsToUpdate;
    idsToUpdate[c.id] = c.id;
    if (c.stackId) idsToUpdate[c.stackId] = c.id;
    if (c.exCircleId) idsToUpdate[c.exCircleId] = c.id;
    if (c.resetTextOnTimeoutId) idsToUpdate[c.resetTextOnTimeoutId] = c.id;

    for (const i in idsToUpdate) {
      const circle = getCircle(i);
      const radius = circle ? circle.attr('r') : '0';
      const circumference = Math.round(Math.PI * 2 * Number(radius));
      state.circles[i] = {
        radius : radius,
        circumference : circumference,
        initialOffset : circumference,
      };
    }
  }

  for (const i of data.circles) {
    const circle = getCircle(i);
    const circumference = state.circles[i].circumference;
    circle.css('stroke-dasharray', circumference);
    circle.css('stroke-dashoffset', 0);
  }

  {
    const circle = $('circle.circle_bg');
    const radius = circle.attr('r');
    const circumference = Math.round(Math.PI * 2 * Number(radius));
    circle.css('stroke-dasharray', circumference);
    circle.css('stroke-dashoffset', 0);
  }
  updateTimedBuffViews(Date.now());
  setupRenderTick();
}

function handleSetCooldown(data) {
  const config = data.config;
  const parentId = config.id;

  if (state.circles[data.id]) {
    state.circles[data.id].endTime = +data.endTime;
    state.circles[data.id].duration = +data.duration;
  }

  if (data.id == config.stackId) {
    // update stack text only
    updateText(parentId, data.text);
  } else if (data.id == parentId && state.cds[parentId]) {
    state.cds[parentId].defaultName = data.defaultName;
    // if (!state.cds[parentId].interval) {
    //  start(parentId);
    //}
    if (data.text) {
      updateText(parentId, data.text);
    }
  }
}

function showSideButton() {
  if (sideButtonTimeout) {
    clearTimeout(sideButtonTimeout);
  }
  $('.sideButtons').css('visibility', 'visible');
}

function hideSideButton() {
  if (sideButtonTimeout) {
    clearTimeout(sideButtonTimeout);
  }
  sideButtonTimeout = setTimeout(() => {
    $('.sideButtons').css('visibility', 'hidden');
  }, 2000);
}

function setupButtons() {
  $('#cooldownSettingButton').on('click', (e) => {
    e.stopPropagation();
    e.preventDefault();
    window.electronApi.openCooldownWinSetting();
  });
}

function notifySize() {
  const r = $('.cooldownControls')[0].getBoundingClientRect();
  const x = Math.floor(r.left);
  const y = Math.floor(r.top);
  window.electronApi.setCooldownWinState('cooldownWindowRect', {
    x,
    y,
    w : Math.ceil(r.right) - x,
    h : Math.ceil(r.bottom) - y,
  });
}

function updateDragHandleOpacity(hover) {
  $('.dragHandleButton').css('opacity', hover ? '1' : '0.5');
}

export function cooldownWindowRenderMain() {
  window.electronApi.onAppData((what: string, data: any) => {
    if (what == 'cooldownWinContent') {
      $('.cooldownWindow').html(data.html);
      initialize(data.data);
      notifySize();
    }

    if (what === 'buffWarning' && state.configs?.[data.id]) {
      state.configs[data.id].warningSeconds = data.value;
    }
    if (what == 'setCooldown') {
      handleSetCooldown(data);
    }

    if (what == 'setTimedBuffs') {
      timedBuffs = data;
      updateTimedBuffViews(Date.now());
    }

    if (what == 'setScale') {
      $('.cooldownWindow').css('zoom', String(data));
      notifySize();
    }

    if (what == 'hover') {
      updateDragHandleOpacity(data);
      if (data) {
        showSideButton();
      } else {
        hideSideButton();
      }
    }
  });

  setupButtons();

  window.electronApi.windowReady();
}
