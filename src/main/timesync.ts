const deltaTimeCircularBuffer = [];
const deltaTimeCircularBufferMaxSize = 10;
let avgDt;

export function timesyncAddTimestamp(serverTime, localTime) {
  const dt = +serverTime - +localTime;
  // console.log(`timesyncAddTimestamp dt: ${dt}`);
  deltaTimeCircularBuffer.push(dt);
  while (deltaTimeCircularBuffer.length > deltaTimeCircularBufferMaxSize) {
    deltaTimeCircularBuffer.shift();
  }

  avgDt = deltaTimeCircularBuffer[deltaTimeCircularBuffer.length - 1];
  if (deltaTimeCircularBuffer.length > 2) {
    const max = Math.max(deltaTimeCircularBuffer);
    const min = Math.min(deltaTimeCircularBuffer);
    let sum = 0;
    let count = 0;
    for (const dt of deltaTimeCircularBuffer) {
      if (dt != min && dt != max) {
        sum += dt;
        count++;
      }
    }
    avgDt = Math.round(sum / count);
  }
}

export function timesyncAdjustTime(serverTime) {
  if (avgDt) return +serverTime - avgDt;
  return serverTime;
}
