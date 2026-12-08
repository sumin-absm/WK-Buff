import fs from 'node:fs';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url);
const decoderPath = process.argv[2] ?? require.resolve('srserver/bin/proto');
const source = fs.readFileSync(decoderPath, 'utf8');
const loader = /\brequire\((['"])node-api-dotnet\/net(?:8|10)\.0\1\)/g;

if ([...source.matchAll(loader)].length !== 1) {
  throw new Error(`Expected one supported .NET runtime import in ${decoderPath}`);
}

const configured = source.replace(loader, 'require($1node-api-dotnet/net10.0$1)');
if (configured !== source) fs.writeFileSync(decoderPath, configured);
