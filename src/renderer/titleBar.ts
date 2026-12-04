export function setupTitleBar() {
  $('#settingButton').on('click', (e) => {
    e.stopPropagation();
    e.preventDefault();
    window.electronApi.openSetting();
  });
  $('#exitButton').on('click', (e) => {
    e.stopPropagation();
    e.preventDefault();
    window.close();
  });
  $('#minimizeButton').on('click', (e) => {
    e.stopPropagation();
    e.preventDefault();
    window.electronApi.minimizeWindow();
  });

  $('#clearAllEncountersButton').on('click', (e) => {
    e.stopPropagation();
    e.preventDefault();
    window.electronApi.clearEncounters(false);
  });
  $('#clearCurrentEncountersButton').on('click', (e) => {
    e.stopPropagation();
    e.preventDefault();
    window.electronApi.clearEncounters(true);
  });
  $('#endCurrentEncounterButton').on('click', (e) => {
    e.stopPropagation();
    e.preventDefault();
    window.electronApi.endCurrentEncounter();
  });

  $('#cooldownWinButton').on('click', (e) => {
    e.stopPropagation();
    e.preventDefault();
    window.electronApi.openCooldownWin();
  });
}
