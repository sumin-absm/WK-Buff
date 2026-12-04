import {localize, setLocalizationTable} from './localization';
import {resizeWindowHeight} from './resizeWindow';
import {dummyIcon, liveIcon, nonDummyIcon, pauseIcon} from './svgIcons';

let paused = false;
let pausedForEncounter = -1;
const lastContents = {
  'meter' : '',
  'pauseUnpause' : '',
  'dummyMode' : '',
};
const lastClickTime = {
  'dummyMode' : 0,
};

const buttonDebounceTime = 300;
const resizePadding = 15;

function setEncounterOnClick() {
  const encounterDiv = $('div#encounterShown');
  const encounterList = $('div#encounterList');
  encounterDiv.css('display', 'block');
  encounterList.css('display', 'none');
  encounterDiv.on('click', (e) => {
    e.stopPropagation();
    e.preventDefault();
    encounterDiv.css('display', 'none');
    encounterList.css('display', 'block');
    resizeWindowHeight(window, resizePadding);
    paused = true;
  });

  $('div#encounterList tbody tr').each((i, element) => {
    const isCurrent = $(element).hasClass('currentEncounter');
    $(element).on('click', (e) => {
      e.stopPropagation();
      e.preventDefault();
      const data = {
        'encounterId' : element.id,
        'bossOnly' : false,
      };
      pausedForEncounter = Number(element.id);
      if (isCurrent) {
        paused = false;
        pausedForEncounter = -1;
      }

      const encounterDiv = $('div#encounterShown');
      const encounterList = $('div#encounterList');
      encounterDiv.css('display', 'block');
      encounterList.css('display', 'none');
      resizeWindowHeight(window, resizePadding);

      window.electronApi.renderEncounter(data);
    });
  });

  $('div.showBossOnly').each((i, element) => {
    $(element).on('click', (e) => {
      e.stopPropagation();
      e.preventDefault();
      const data = {
        'encounterId' : element.id,
        'bossOnly' : true,
      };
      pausedForEncounter = Number(element.id);
      // paused = false;
      window.electronApi.renderEncounter(data);
    });
  });

  $('div.notShowBossOnly').each((i, element) => {
    $(element).on('click', (e) => {
      e.stopPropagation();
      e.preventDefault();
      const data = {
        'encounterId' : element.id,
        'bossOnly' : false,
      };
      pausedForEncounter = Number(element.id);
      // paused = false;
      window.electronApi.renderEncounter(data);
    });
  });
}

function setDpsEntryOnClick() {
  $('table.dpsTable tbody tr.hoverHighlight').each((i, element) => {
    try {
      const re = /([0-9]*)_##_(.*)/;
      const m = element.id.match(re);
      const encounterId = Number(m[1]);
      const entityId = m[2];
      $(element).on('click', (e) => {
        e.stopPropagation();
        e.preventDefault();
        window.electronApi.renderPlayerBreakdown({
          encounterId : encounterId,
          entityId : entityId,
        });
      });
    } catch (e) {
      console.log(e);
    }
  });
}

// TODO: same logic in meter.ts
function isPausedForEncounter(encounterId: number) {
  return Math.floor(encounterId / 2) == Math.floor(pausedForEncounter / 2);
}

function setPauseUnpauseIcon(forceUnpause: boolean) {
  // don't use forceUnpause anymore, always show the current internal state
  // const usePauseIcon = paused & !forceUnpause;
  const usePauseIcon = paused;
  const content = usePauseIcon ?
      `<div class="pauseToggle" id="paused"><div class="pauseToggleIcon">${
          pauseIcon}</div><div class="pauseToggleText">Paused</div></div>` :
      `<div class="pauseToggle" id="live"><div class="pauseToggleIcon">${
          liveIcon}</div><div class="pauseToggleText">Live</div></div>`;

  if (isContentSame(lastContents.pauseUnpause, content)) {
    return;
  }

  lastContents.pauseUnpause = content;
  const iconDiv = $('#pauseUnpause');
  iconDiv.html(content);

  $('div.pauseToggle').each((i, element) => {
    $(element).on('click', (e) => {
      e.stopPropagation();
      e.preventDefault();
      paused = !paused;
      pausedForEncounter = paused ? pausedForEncounter : -1;
      setPauseUnpauseIcon(false);
    });
  });
}

function setDummyModeIcon(bIsDummyMode: boolean) {
  const content = bIsDummyMode ? dummyIcon : nonDummyIcon;
  if (isContentSame(lastContents.dummyMode, content)) {
    return;
  }

  lastContents.dummyMode = content;
  const iconDiv = $('#dummyModeButton');
  iconDiv.html(content);

  $('#dummyModeButton').each((i, element) => {
    $(element).on('click', (e) => {
      const now = Date.now();
      if (now - lastClickTime.dummyMode < buttonDebounceTime) {
        return;
      }
      lastClickTime.dummyMode = now;
      e.stopPropagation();
      e.preventDefault();

      window.electronApi.dummyModeToggle();
    });
  });
}

function isContentSame(a: string, b: string) {
  // const aHash = createHash('sha256').update(a).digest('hex');
  // const bHash = createHash('sha256').update(b).digest('hex');
  // return aHash == bHash;
  return a == b;
}

function setDpsFontSize(val: string) {
  const r = document.querySelector(':root');
  r.style.setProperty('--dps-font-size', val);
}

function setupViewOnlyMode(title) {
  $('#settingButton').css('display', 'none');
  $('#dummyModeButton').css('display', 'none');
  $('#pauseUnpause').css('display', 'none');
  $('#clearAllEncountersButton').css('display', 'none');
  $('#clearCurrentEncountersButton').css('display', 'none');
  $('#endCurrentEncounterButton').css('display', 'none');
  $('#cooldownWinButton').css('display', 'none');

  $('.viewOnlyMode').css('display', 'block');
  $('#viewOnlyModeTitle').html(title);
}

export function meterRenderMain() {
  window.electronApi.onAppData((what: string, data: any) => {
    if (what == 'debugButton') {
      const display = data ? 'block' : 'none';

      $('.debugcontainer').css('display', display);
      $('.downloadUploadWrapper').css('display', display);
      $('.debugText').css('display', display);
    }
    if (what == 'debugText') {
      const newContent = $('.debugText').html() + '<p>' + data;
      $('.debugText').html(newContent);
    }

    if (what == 'localizationTable') {
      setLocalizationTable(data);
    }

    if (what == 'meterUpdate') {
      const meterDiv = $('#meter');
      if (data.forceUnpause) {
        paused = false;
      }

      const bContentSame = isContentSame(lastContents.meter, data.meterDivHtml);

      const nowTimestampStr = () => {
        const date = new Date();
        const hours = date.getHours();
        const minutes = '0' + date.getMinutes();
        const seconds = '0' + date.getSeconds();
        const formattedTime = hours + ':' + minutes.substr(-2) + ':' + seconds.substr(-2);
        return formattedTime;
      };

      /*
      console.log(
          `[${nowTimestampStr()}] meterUpdate: { encounterId: ${data.encounterId}, forceUnpause: ${
              data.forceUnpause} } | paused: ${paused} | pausedForEncounter: ${
              pausedForEncounter} | bContentSame: ${bContentSame} | isPausedForEncounter(${
              data.encounterId}): ${isPausedForEncounter(data.encounterId)}`);
      */

      let bShouldUpdate = !paused & !bContentSame;

      if (pausedForEncounter != -1 && pausedForEncounter == data.encounterId) {
        paused = true;
        bShouldUpdate = !bContentSame;
      }

      // always update pause unpause icon
      setPauseUnpauseIcon(data.forceUnpause);

      if (bShouldUpdate) {
        lastContents.meter = data.meterDivHtml;
        meterDiv.html(data.meterDivHtml);
        setEncounterOnClick();
        setDpsEntryOnClick();
        localize();
        resizeWindowHeight(window, resizePadding);

        window.electronApi.setRenderedEncounter(data.encounterId);
      }
    }

    if (what == 'meterState') {
      setDummyModeIcon(data.bDummyMode);
      setDpsFontSize(data.dpsFontSize);
      if (data.bViewOnlyMode) {
        setupViewOnlyMode(data.viewOnlyModeTitle);
      }
    }

    if (what == 'loadingReason') {
      $('.loadingReason').text(data.text);
      $('.lds-dual-ring').css('display', data.icon ? 'block' : 'none');
      localize();
    }

    if (what == 'appVersion') {
      $('.appVersion').text(data);
    }
  });
  window.electronApi.getAppData('debugButton');
  window.electronApi.windowReady();
}
