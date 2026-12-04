import fs from 'node:fs';
import path from 'node:path';
import {minify} from 'terser';

async function generateWorkerJs() {
  const result = await minify(
      fs.readFileSync(`${__dirname}/../src/main/games/sr/buffInfoParserWorker.ts`, 'utf8'), {
        mangle : true,
        ecma : 2015,
        compress : {
          dead_code : true,
          global_defs : {DEBUG : false},
        }
      });

  const workerDir = path.join(__dirname, '../worker');
  const filepath = path.join(workerDir, 'buffInfoParserWorker.js');
  if (!fs.existsSync(workerDir)) {
    fs.mkdirSync(workerDir);
  }
  fs.writeFileSync(filepath, result.code);
}

generateWorkerJs();
