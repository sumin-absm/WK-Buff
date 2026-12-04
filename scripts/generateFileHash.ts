import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

async function generateHash(filepath) {
  try {
    const hash = crypto.createHash('sha256');
    const rs = fs.createReadStream(filepath);
    for await (const chunk of rs) {
      hash.update(chunk);
    }
    return hash.digest('hex');
  } catch (error) {
    console.error(`Error while calculating hash on ${filepath}:`, error);
    return false;
  }
}

function main() {
  const exe = 'MeterHotkey.exe';
  const filepath = path.join(process.cwd(), exe);
  const h = generateHash(filepath).then((h) => {
    const content = `export const MeterHotkeyHash = '${h}';`;
    const meterHotkeyHashPath = path.join(process.cwd(), 'src/main/meterHotkeyHash.ts');
    fs.writeFileSync(meterHotkeyHashPath, content);
    console.log(content);
  });
}

main();
