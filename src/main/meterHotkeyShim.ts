import express from 'express';

import {meter} from './meter';

const app = express();
const ServerPort = 8703;

// if listen on localhost the meter events are delayed by a lot
// app.listen(Nappo.ServerPort, '127.0.0.1', () => {
export function meterHotkeyWebServer() {
  app.listen(ServerPort, '127.0.0.1', () => {
       console.log('MeterHotkey Web Server Started');
     }).on('error', (e) => {
    if (e.code === 'EADDRINUSE') {
      console.log('Address in use');
      // process.exit(1);
    } else {
      console.error(e);
    }
  });

  app.get('/meterevent/end', (req, res) => {
    meter.endCurrentEncounter();
    res.json([]);
  });
  app.get('/meterevent/clearcurrent', (req, res) => {
    meter.clearEncounters(true);
    res.json([]);
  });
  app.get('/meterevent/clearall', (req, res) => {
    meter.clearEncounters(false);
    res.json([]);
  });
  app.get('/meterevent/unpause', (req, res) => {
    meter.unpauseMeter();
    res.json([]);
  });
}
