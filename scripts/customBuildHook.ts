import AdmZip from 'adm-zip';
import fs from 'node:fs';
import path from 'node:path';

import {cooldownWinMode} from '../src/main/cooldownWinMode.ts';

function createZip(context) {
  const name = `${context.packager.appInfo.productName}-v${context.packager.appInfo.version}-win-x64`;
  const dst = path.join(path.dirname(context.appOutDir), `${name}.zip`);

  const zip = new AdmZip();
  zip.addLocalFolder(context.appOutDir, name);
  for (const file of ['README.md', 'LICENSE']) {
    zip.addLocalFile(path.join(context.packager.projectDir, file), name);
  }
  zip.addLocalFolder(path.join(context.packager.projectDir, 'docs'), `${name}/docs`);
  zip.addLocalFile(path.join(context.packager.projectDir, 'node_modules', 'srserver', 'LICENSE'),
                   `${name}/licenses`, 'srserver-LICENSE.txt');
  zip.addLocalFile(path.join(context.packager.projectDir, 'node_modules', 'node-api-dotnet', 'LICENSE'),
                   `${name}/licenses`, 'node-api-dotnet-LICENSE.txt');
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
    fs.rmSync(filepath, {force : true});
  }
};

export const afterSign = async function(context) {
  if (cooldownWinMode) {
    console.log(`cooldownWinMode afterSign cleanup`);
    createZip(context);
    const root = path.dirname(context.packager.projectDir);
    if (fs.existsSync(path.join(root, 'WK-Buff', 'WK-Buff.exe'))) {
      const {installLocalBuff} = await import('./installLocalBuff.mjs');
      installLocalBuff(context.appOutDir, root);
    }
  }
};
