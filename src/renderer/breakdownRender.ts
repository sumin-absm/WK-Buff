import {localize, setLocalizationTable} from './localization';
import {resizeWindowHeight} from './resizeWindow';

const resizePadding = 15;

function setDpsFontSize(val: string) {
  const r = document.querySelector(':root');
  r.style.setProperty('--dps-font-size', val);
}

// this makes it when the breakdown content is larger than the window,
// it allows the content to be scrolled
function updateMainWindowHeight() {
  $('.mainWindow').css('max-height', `${window.innerHeight - 47}px`);
}

export function breakdownRenderMain() {
  window.electronApi.onBreakdownData((data: {title: string, html: string, meterState: any}) => {
    // disable specific title for breakdown, for OBS to find breakdown window easier
    document.title = 'Skill Breakdown';
    $('.titleBarText').html(data.title);
    $('#meter').html(data.html);
    if (data.meterState && data.meterState.dpsFontSize) {
      setDpsFontSize(data.meterState.dpsFontSize);
    }
    localize();
    resizeWindowHeight(window, resizePadding);
    updateMainWindowHeight();
    addEventListener('resize', () => updateMainWindowHeight());
  });

  window.electronApi.onAppData((what: string, data: any) => {
    if (what == 'localizationTable') {
      setLocalizationTable(data);
    }

    if (what == 'appVersion') {
      $('.appVersion').text(data);
    }
  });

  window.electronApi.windowReady();
}
