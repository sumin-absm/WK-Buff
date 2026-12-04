import {exec} from 'node:child_process';
import path from 'node:path';



// sample output
// TCP,BPSR.exe,32112,CLOSE_WAIT,172.16.1.200,43.159.106.90
// TCP,BPSR.exe,32112,CLOSE_WAIT,172.16.1.200,43.159.106.90
// TCP,BPSR.exe,32112,CLOSE_WAIT,172.16.1.200,43.159.106.90
// TCP,BPSR.exe,32112,CLOSE_WAIT,172.16.1.200,43.159.106.90
// TCP,BPSR.exe,32112,ESTABLISHED,172.16.1.200,43.174.232.118
async function tcpvcon() {
  const exe = 'tcpvcon.exe';
  const exePath = path.join(process.cwd(), '..', exe);
  const cmd = `${exePath} -cn -nobanner`;
  return await new Promise((resolve) => {
    exec(cmd, (err, stdout, stderr) => {
      resolve(stdout);
    });
  });
}

let lastUpdateTime;
const updateInterval = 2000;
export async function updateIpToProcMap() {
  if (!lastUpdateTime || Date.now() - lastUpdateTime > updateInterval) {
    // console.log('update packetFilter');
    lastUpdateTime = Date.now();
    await updateIpToProcMapInternal();
  }
}

const mapping = {};
async function updateIpToProcMapInternal() {
  const output = await tcpvcon();

  const lines = output.split(/\r?\n/);
  for (const line of lines) {
    const m = line.match(
        /^TCP,([a-zA-Z0-9]*[.]exe),([0-9]+),(?:CLOSE_WAIT|ESTABLISHED|SYN_SENT),([0-9]*\.[0-9]*\.[0-9]*\.[0-9]*),([0-9]*\.[0-9]*\.[0-9]*\.[0-9]*)$/);
    if (m) {
      const exe = m[1];
      const pid = m[2];
      const local = m[3];
      const remote = m[4];

      // ignore localhost remote
      if (remote == '127.0.0.1') continue;

      mapping[remote] = exe;
    }
  }
}

export function getIpToProcMap() {
  return mapping;
}
