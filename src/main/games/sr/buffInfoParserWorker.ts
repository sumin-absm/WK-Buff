// no longer used with the new updated proto
/*
import Long from 'long';

function read_uint32(r) {
  let value = 4294967295;  // optimizer type-hint, tends to deopt otherwise (?!)

  value = (r.buf[r.pos] & 127) >>> 0;
  if (r.buf[r.pos++] < 128) return value;
  value = (value | (r.buf[r.pos] & 127) << 7) >>> 0;
  if (r.buf[r.pos++] < 128) return value;
  value = (value | (r.buf[r.pos] & 127) << 14) >>> 0;
  if (r.buf[r.pos++] < 128) return value;
  value = (value | (r.buf[r.pos] & 127) << 21) >>> 0;
  if (r.buf[r.pos++] < 128) return value;
  value = (value | (r.buf[r.pos] & 127) << 28) >>> 0;

  return value;
}

function read_uint64(r) {
  const bits = new Long(0, 0);
  let i = 0;
  const len = r.buf.length;
  if (len - r.pos > 4) {  // fast route (lo)
    for (; i < 4; ++i) {
      // 1st..4th
      bits.low = (bits.low | (r.buf[r.pos] & 127) << i * 7) >>> 0;
      if (r.buf[r.pos++] < 128) return bits;
    }
    // 5th
    bits.low = (bits.low | (r.buf[r.pos] & 127) << 28) >>> 0;
    bits.high = (bits.high | (r.buf[r.pos] & 127) >> 4) >>> 0;
    if (r.buf[r.pos++] < 128) return bits;
    i = 0;
  } else {
    for (; i < 3; ++i) {
      if (r.pos >= len) throw indexOutOfRange(this);
      // 1st..3th
      bits.low = (bits.low | (r.buf[r.pos] & 127) << i * 7) >>> 0;
      if (r.buf[r.pos++] < 128) return bits;
    }
    // 4th
    bits.low = (bits.low | (r.buf[r.pos++] & 127) << i * 7) >>> 0;
    return bits;
  }
  if (len - r.pos > 4) {  // fast route (hi)
    for (; i < 5; ++i) {
      // 6th..10th
      bits.high = (bits.high | (r.buf[r.pos] & 127) << i * 7 + 3) >>> 0;
      if (r.buf[r.pos++] < 128) return bits;
    }
  } else {
    for (; i < 5; ++i) {
      if (r.pos >= len) throw indexOutOfRange(this);
      // 6th..10th
      bits.high = (bits.high | (r.buf[r.pos] & 127) << i * 7 + 3) >>> 0;
      if (r.buf[r.pos++] < 128) return bits;
    }
  }
}

function parseAllValues(buf, pos = 0) {
  const out = [];
  while (pos < buf.length) {
    const b = buf[pos++];
    let valSize = 1;

    while (buf[pos + valSize - 1] & 0x80) {
      valSize++;
    }

    if (valSize > 10 || pos + valSize > buf.length) {
      break;
    }

    let value =
        valSize > 5 ? read_uint64({buf : buf, pos : pos}) : read_uint32({buf : buf, pos : pos});
    const valueHex = value.toString(16);
    // TODO: hack
    if (value.low && value.high && value.low == 0xffffffff && value.high == 0xffffffff) {
      value = -1;
    }

    out.push({'typeByte' : b, 'value' : value, 'pos' : pos - 1});

    pos += valSize;
  }
  return out;
}

function maskTypeByte(b) {
  return (b & 0xf8);
}

export async function matchSinglePass({buf, pos, pattern}) {
  const allValues = parseAllValues(buf, pos);
  // for (let i = 0; i < allValues.length; i++) {
  //   const pat = pattern[0];
  //   if (allValues[i].typeByte == pat.typeByte) {
  //     startMatchIndex = i;
  //     break;
  //   }
  // }

  let patternIndex = 0;
  const parsedValues = [];
  for (let i = 0; i < allValues.length;) {
    const pat = pattern[patternIndex];
    if (maskTypeByte(allValues[i].typeByte) != maskTypeByte(pat.typeByte)) {
      // console.log(`mismatch [${i}] != ${pat.typeByte}`);
      return undefined;
    }
    if (pat.value != undefined && pat.value != allValues[i].value) {
      return undefined;
    }

    parsedValues.push(allValues[i].value);
    patternIndex++;
    i++;

    if (patternIndex == pattern.length) {
      return {'pos' : allValues[i].pos, 'values' : parsedValues, 'pattern' : pattern};
    }
  }

  return undefined;
}
*/
