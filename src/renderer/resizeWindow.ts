export function resizeWindowHeight(win, padding: number, maxHeight: number = 1000) {
  let mw = $('.mainWindow').outerHeight();
  let tb = $('.titleBar').outerHeight();
  mw = mw ? mw : 0;
  tb = tb ? tb : 0;
  let newHeight = mw + tb + padding;
  newHeight = newHeight > maxHeight ? maxHeight : newHeight;
  win.electronApi.resizeWindow(-1, newHeight);

  // console.log(`mw: ${$('.mainWindow').outerHeight()} title: ${
  //     $('.titleBar').outerHeight()} newHeight: ${newHeight}`);
}
