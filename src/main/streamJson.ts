import fs from 'node:fs';
import {Readable} from 'node:stream';
import zlib from 'node:zlib';
import {chain} from 'stream-chain';
import {parser} from 'stream-json';
import {ignore} from 'stream-json/filters/Ignore';
import {pick} from 'stream-json/filters/Pick';
import {streamValues} from 'stream-json/streamers/StreamValues';

function loadStream(filepath: string) {
  const pipeline = chain([
    fs.createReadStream(filepath),
    zlib.createGunzip(),
    parser(),
    // pick({filter : filter}),
    streamValues(),
    data => data.value,
  ]);
  return pipeline;
}

function saveStream(filepath: string, readable: Readable, append: boolean = false) {
  const pipeline = chain([
    readable,
    zlib.createGzip(),
    fs.createWriteStream(filepath, {flags : append ? 'a' : 'w'}),
  ]);

  pipeline.on('error', (error) => {
    console.error(error);
  });

  return pipeline;
}

async function writeEndingBracket(filepath) {
  await new Promise((resolve, reject) => {
    const readable = new Readable({read() {}});
    const pipeline = chain([
      readable,
      zlib.createGzip(),
      fs.createWriteStream(filepath, {flags : 'a'}),
    ]);

    pipeline.on('error', (error) => {
      console.error(error)
      reject(error);
    });

    pipeline.on('end', () => {
      resolve();
    });

    readable.push(']');
    readable.push(null);
  });
}

class AutoSaveToFile {
  constructor(filepath: string, initialMetaData: any) {
    this.filepath = filepath;
    this.initialMetaData = initialMetaData;
    this.makeReadable(false);
  }

  makeReadable(append: boolean) {
    this.readable = new Readable({read() {}});
    this.readable.pipeline = saveStream(this.filepath, this.readable, append);
    if (!append) {
      this.readable.push('[' + JSON.stringify(this.initialMetaData));
    }
  }

  async finishSave(saveFilePath: string) {
    if (this.finishPromise) {
      // finish is already in progress
      // console.log('finishSave already in progress');
      await this.finishPromise;
      return;
    }
    if (!this.readable || !this.readable.pipeline) {
      console.error(`invalid readable or pipeline ${this.readable}`);
      return;
    }

    this.finishPromise = new Promise((resolve) => {
      const endPromise = new Promise((r) => {
        this.readable.pipeline.on('end', async () => {
          // console.log(`saveStream finish`);

          if (saveFilePath) {
            fs.copyFileSync(this.filepath, saveFilePath);
            await writeEndingBracket(saveFilePath);
          }
          r();
        });
      });

      endPromise.then(() => {
        this.makeReadable(true);
        resolve();
      });
    });

    this.readable.push(null);

    await this.finishPromise;
    this.finishPromise = null;
  }

  async provideData(data) {
    if (this.finishPromise) {
      await this.finishPromise;
    }
    this.readable.push(',' + JSON.stringify(data));
  }
}

function saveToFileReadable(filepath) {
  const readable = new DataReadable();
  const pipeline = saveStream(filepath, readable);
  readable.pipeline = pipeline;
  return readable;
}

export const streamJson = {
  loadStream : loadStream,
  AutoSaveToFile : AutoSaveToFile,
};
