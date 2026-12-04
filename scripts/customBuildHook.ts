import AdmZip from 'adm-zip';
import fs from 'node:fs';
import path from 'node:path';

import {cooldownWinMode} from '../src/main/cooldownWinMode.ts';

function createZip(context) {
  const dst = '../nappo-buff.zip';

  const zip = new AdmZip();
  zip.addLocalFolder(context.appOutDir, './nappo-buff');
  zip.writeZip(dst);
  console.log(`created ${dst}`);
}

function tryRemoveElevateExe(context) {
  try {
    console.log('removing elevate.exe');
    fs.rmSync(path.join(context.appOutDir, 'resources', 'elevate.exe'));
  } catch {
    console.log('elevate.exe not found');
  }
}

export const afterPack = async function(context) {
  if (cooldownWinMode) {
    console.log(`cooldownWinMode afterPack cleanup, appOutDir: ${context.appOutDir}`);

    const filepath = path.join(context.appOutDir, 'MeterHotkey.exe');
    console.log('removing MeterHotkey.exe');
    fs.rmSync(filepath);
  }
};

export const afterSign = async function(context) {
  if (cooldownWinMode) {
    console.log(`cooldownWinMode afterSign cleanup`);
    const exeOrig = path.join(context.appOutDir, 'nappo-meter.exe');
    const exeNew = path.join(context.appOutDir, 'nappo-buff.exe');
    fs.renameSync(exeOrig, exeNew);

    createZip(context);
  }
};
