import fs from 'node:fs';
import path from 'node:path';


function main() {
  let enable = false;
  if (process.argv[process.argv.length - 1] == '1') {
    enable = true;
  }
  const content = `export const cooldownWinMode = ${enable};`;
  const filepath = path.join(process.cwd(), 'src/main/cooldownWinMode.ts');
  fs.writeFileSync(filepath, content);
}

main();
