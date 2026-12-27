import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export function installLocalBuff(source, root) {
  const target = path.join(root, 'WK-Buff');
  const stage = fs.mkdtempSync(path.join(root, '.wk-stage-'));
  const backup = path.join(stage, 'previous');
  const next = path.join(stage, 'next');
  try {
    for (const file of ['WK-Buff.exe', 'resources/app.asar']) {
      fs.accessSync(path.join(source, file));
    }
    const installed = fs.existsSync(target);
    if (installed) {
      fs.accessSync(path.join(target, 'WK-Buff.exe'));
      fs.cpSync(target, next, {recursive: true, verbatimSymlinks: true});
    }
    fs.cpSync(source, next, {
      recursive: true,
      filter: file => !file.endsWith('Config.json') && path.basename(file) !== 'combatHistory.json',
    });
    if (installed) fs.renameSync(target, backup);
    try {
      fs.renameSync(next, target);
    } catch (error) {
      if (installed) fs.renameSync(backup, target);
      throw error;
    }
    fs.rmSync(stage, {recursive: true, force: true});
    console.log(path.join(target, 'WK-Buff.exe'));
  } catch (error) {
    if (!fs.existsSync(backup)) fs.rmSync(stage, {recursive: true, force: true});
    throw error;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  installLocalBuff(path.resolve(process.argv[2]), fileURLToPath(new URL('../../', import.meta.url)));
}
