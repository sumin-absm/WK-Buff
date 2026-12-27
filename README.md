# WK-Buff v0.5.0

A Windows overlay for tracking buffs, internal cooldowns, and stacks in **Blue Protocol: Star Resonance**. Built on Nappo Meter.

![WK-Buff overlay showing Vigor Spike, Phantom Arrow, the four Stat Symphony timers, and Perfect Harmony](docs/images/buff-bar.png)

*The v0.1.0 overlay captured with replayed buff events.*

## Features

| Buff | What the overlay shows |
| --- | --- |
| **Stat Symphony** | Separate timers for buffs gained from Basic Attacks, Special Attacks, Mastery Skills, and Ultimate Skills. The stack counter shows the total out of four. |
| **Perfect Harmony** | A circular timer with a **light blue** ring while waiting for activation and a **green** ring while the effect is active. |
| **Phantom Arrow** | The center shows the current stacks. The inner ring shows the internal cooldown, which starts at 7 seconds or 10 seconds with the alternate node. Special Attacks can shorten it by 0.6 seconds. The outer ring starts at 60 seconds and refills on a stack refresh, including when Phantom Arrow triggers at maximum stacks. |
| **Vigor Spike** | The remaining buff duration and cooldown. A `~` marks an estimated cooldown while the overlay waits for server data. |
| **Other features** | Spiral Flame and other supported buffs, a separate stats window, and settings for which buffs appear, their order, and the overlay size. |

## Download and run

- **Release asset** `WK-Buff-v0.5.0-win-x64.zip`
- **Requirements** Windows x64, [Npcap](https://npcap.com/#download), and [.NET 10 Runtime for Windows x64](https://dotnet.microsoft.com/en-us/download/dotnet/10.0)

1. Use the ZIP for this build. Published builds are available on [GitHub Releases](https://github.com/sumin-absm/WK-Buff/releases).
2. Extract the entire ZIP to a writable folder. Keep `WK-Buff.exe` alongside `resources`, `locales`, and the bundled DLLs.
3. Run `WK-Buff.exe`, then trigger a supported buff in the game.
4. Hover over the overlay's drag handle to reveal the settings and exit buttons. Use the settings to choose and reorder buffs.

To keep your overlay settings when upgrading, close the app and copy `cooldownWinConfig.json` from the previous folder into the new one.

The bundled Node-API host runs the packet decoder on .NET 10. The upstream decoder assembly was compiled for `net8.0-windows`.

## Combat analysis

Open **Settings → Combat analysis**. Auto record starts on your first outgoing damage hit. After 10 seconds without another hit, the saved fight ends at the last hit. A single hit gets a one-second window. Use **Start manual** before a pull and **Finish & save** after it to include downtime. Death, a character or server change, and normal app exit also end recording. Turn off **Auto record** between fights to record manually only.

The timeline tracks the buffs enabled at the start, even if you switch presets. Green segments show active time. Hover over them for start and end times. Uptime is the total active time divided by fight duration. Overlapping effects count once. Perfect Harmony excludes waiting, Vigor Spike excludes cooldown and Phantom Arrow measures the stack reset window. Missing events can affect the results, especially for untimed effects.

**History** keeps the last 30 completed fights in `combatHistory.json` beside the app. It includes timestamps, buff IDs, labels and active intervals. It stays out of profile exports. Copy this file along with your settings when upgrading.

## Profiles and expiry alerts

Select one of the three slots in Settings. Rename it or copy its buff settings to another slot. Copy preserves the destination name. Reset restores defaults for the selected slot, including its name and custom entries.

**Export JSON** saves the active profile with its name, selected buffs, custom names, order, sizes, and alerts. Window positions, stats settings, and recent effects stay local. **Import JSON** validates a shared file before asking to replace the current slot.

Choose **Off** (default), **1s**, **2s**, **3s**, or **5s** in the **Expiry alert** column. An orange outline marks the final seconds. Phantom Arrow uses the stack reset timer. Cooldowns, untimed effects and Perfect Harmony's waiting phase do not trigger alerts.

## Live buff finder

Open **Settings → Live buff finder & custom buffs**. Search the last 200 distinct buff IDs seen on your character by ID or name. Use **Active only** to hide expired effects. Choose **Select**, enter an optional short label, then choose **Add to preset**. You can also enter a buff ID directly. Use the buff ID, not the skill ID.

Each preset supports 24 custom entries. Drag to reorder, toggle visibility, or use **×** to remove an entry. Custom tiles show remaining time and stacks. **ON** means the effect has no reported duration. Missing removal events may leave it visible until a reset. Names depend on the bundled game data. The recent list stays in memory and clears on death, character change, server change or exit.

## Buff bar presets

Switch between **Preset 1**, **Preset 2**, and **Preset 3** in Settings or right-click the tray icon and choose **Buff bar presets**. Your existing bar starts in Preset 1. The first time you select an unused slot, it copies the current bar.

Each preset automatically saves buff visibility, order, widget size, and circle size. Window positions and stats settings are shared. WK-Buff remembers the last selected preset on restart. Back up `cooldownWinConfig.json` to keep all three presets.

## Tray controls

Double-click the WK-Buff icon in the Windows notification area to open Settings. Launching WK-Buff again also opens Settings in the running instance.

Right-click the icon to reset window positions on the primary monitor, check GitHub for updates, or exit. Resetting positions preserves your buff selection, order, and size. Update checks run on request. When a newer version is available, choose **View release** to open its GitHub page.

## Verification

Simulated fights covered automatic and manual recording, overlapping effects, early removal, death, and saved history. Replay tests covered Stat Symphony stack changes, Perfect Harmony's ring colors, and Phantom Arrow's cooldown reduction and 60-second refresh. Previous package tests also verified two-row layout, Settings and Exit click handling, and the .NET 10 decoder. Live in-game verification is pending.

## Credits and licenses

This project is based on Snow's [Nappo Meter](https://github.com/s-now25/nappo-meter). The overlay's license notice is in [LICENSE](LICENSE).

The bundled `srserver` backend is licensed under AGPL-3.0. Its [source and build files](https://github.com/s-now25/srserver/tree/6bb8b3172bf6fc4afec646cfb02c428f6d58bbbb) and [license](https://github.com/s-now25/srserver/blob/6bb8b3172bf6fc4afec646cfb02c428f6d58bbbb/LICENSE) are available at the pinned commit. The ZIP includes license notices for `srserver`, Electron, Chromium, and `node-api-dotnet`.
