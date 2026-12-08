import jquery from 'jquery';

import {breakdownRenderMain} from './breakdownRender';
import {cooldownWindowRenderMain} from './cooldownWindowRender';
import {cooldownWinSettingRenderMain} from './cooldownWinSettingRender';
import {mechHelperRenderMain} from './mechHelperRender';
import {meterRenderMain} from './meterRender';
import {settingRenderMain} from './settingRender';
import {statWindowRenderMain} from './statWindowRender';
import {setupTitleBar} from './titleBar';

function main() {
  Object.assign(window, {$ : jquery, jQuery : jquery});
  setupTitleBar();

  let path = document.location.pathname;
  path = path.substring(path.lastIndexOf('/') + 1);

  if (path == 'index.html') {
    meterRenderMain();
  }
  if (path == 'breakdown.html') {
    breakdownRenderMain();
  }
  if (path == 'setting.html') {
    settingRenderMain();
  }
  if (path == 'cooldownWindow.html') {
    cooldownWindowRenderMain();
  }
  if (path == 'cooldownWinSetting.html') {
    cooldownWinSettingRenderMain();
  }
  if (path == 'statWindow.html') {
    statWindowRenderMain();
  }
  if (path == 'mechHelper.html') {
    mechHelperRenderMain();
  }
}
main();
