let state = {};
let renderTickInterval = undefined;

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
    clearInterval(state.renderTickInterval);
  }

  renderTickInterval = setInterval(() => {
    const now = Date.now();
    for (const parentId of Object.keys(state.cds)) {
      if (!getCircle(parentId)) continue;
      if (!state.cds[parentId]) continue;
      const idsToUpdate = state.cds[parentId].idsToUpdate;
      if (!idsToUpdate) continue;

      for (const i in idsToUpdate) {
        updateProgress(i);
      }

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
  for (const parentId of Object.keys(data.configs)) {
    const c = data.configs[parentId];
    state.cds[c.id] = {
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

function setupButtons() {
  $('#cooldownSettingButton').on('click', (e) => {
    e.stopPropagation();
    e.preventDefault();
    window.electronApi.openCooldownWinSetting();
  });
}

function notifySize() {
  // using dragHandle
  const r = $('.dragHandleButton')[0].getBoundingClientRect();
  window.electronApi.setMechHelperState('windowRect', {
    x : r.x,
    y : r.y,
    w : r.width,
    h : r.height,
  });
}

function drawEntityPositions(positions) {
  let minX = undefined;
  let minY = undefined;
  let maxX = undefined;
  let maxY = undefined;
  for (let [entity, pos] of Object.entries(positions)) {
    if (minX == undefined) minX = pos.X;
    if (maxX == undefined) maxX = pos.X;
    if (minY == undefined) minY = pos.Z;
    if (maxY == undefined) maxY = pos.Z;

    if (pos.X < minX) minX = pos.X;
    if (pos.X > maxX) maxX = pos.X;
    if (pos.Z < minY) minY = pos.Z;
    if (pos.Z > maxY) maxY = pos.Z;
  }

  const width = 500;
  const margin = 50;
  let ratiox = (width - 2 * margin) / (maxX - minX);
  let ratioy = (width - 2 * margin) / (maxY - minY);
  if (ratiox > ratioy)
    ratiox = ratioy;
  else
    ratioy = ratiox;


  const canvas = document.getElementById('entityPositions');
  if (!canvas) {
    return;
  }

  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, width, width);

  for (let [entity, pos] of Object.entries(positions)) {
    // flip to display correctly?
    const x = Math.floor((pos.X - minX) * ratiox + margin);
    const y = Math.floor((width - 2 * margin) - (pos.Z - minY) * ratioy + margin);

    // console.log(`draw (${x}, ${y})`);

    ctx.beginPath();
    const radius = 15;
    ctx.arc(x, y, radius, 0, 2 * Math.PI);
    // ctx.fillStyle = 'red';
    // ctx.fill();
    ctx.stroke();

    ctx.font = '10px Arial';
    ctx.fillText(entity, x + 2 - radius, y);
  }
}

export function mechHelperRenderMain() {
  window.electronApi.onAppData((what: string, data: any) => {
    if (what == 'mechHelperContent') {
      $('.mechHelperContent').html(data);
    }

    if (what == 'entityPositions') {
      drawEntityPositions(data);
    }
  });

  window.electronApi.windowReady();

  notifySize();
}
