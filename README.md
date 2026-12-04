# This project is no longer being developed #

# Nappo Meter

DPS meter for Star Resonancce

## Requirements
- ~~Need `nappo` branch of `star-resonance-damage-counter (https://github.com/s-now25/srserver.git)` with path `./../srserver`~~ (build script should take care of this now)
- Need `MeterHotkey.exe` in `./`

## How it works

- starts `srserver` backend and exec `MeterHotkey.exe`
- starts frontend electron app
- frontend and backend communicates via http server on port 8703
    - frontend and backend used to be 2 separate processes, this can be optimized to not go through http

## Building

```
./scripts/fullbuild (meter|buff|all)
```

