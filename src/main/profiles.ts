import {DefaultCooldownWinConfig, SupportedCooldowns} from './cooldownWinConfig';
import {timedBuffIds} from './games/sr/timedBuffs';

export const warningOptions = [0, 1, 2, 3, 5];
export function cleanName(value: unknown) {
  if (typeof value !== 'string' || value.length > 24 || /[\u0000-\u001f\u007f]/.test(value))
    throw Error('Use up to 24 printable characters.');
  return value.trim();
}
function bounded(value: unknown, min: number, max: number) {
  if (!Number.isInteger(value) || Number(value) < min || Number(value) > max)
    throw Error('Invalid size, order or warning setting.');
  return Number(value);
}
export function readProfile(data: any) {
  if (data?.format !== 'WK-Buff/1' || !Array.isArray(data.buffs) || data.buffs.length > 100)
    throw Error('Choose a WK-Buff profile exported by this version.');
  const cooldowns: Record<string, any> = structuredClone(DefaultCooldownWinConfig.cooldowns);
  const seen = new Set<string>();
  let custom = 0;
  for (const item of data.buffs) {
    const id = item?.id;
    if (typeof id !== 'string' || !/^[1-9]\d{0,9}$/.test(id) || Number(id)>4294967295 ||
        seen.has(id) || typeof item.enable !== 'boolean' || !warningOptions.includes(item.warningSeconds))
      throw Error('Invalid or duplicate buff entry.');
    seen.add(id);
    const entry: any = {enable:item.enable, order:bounded(item.order,0,9999), warningSeconds:item.warningSeconds};
    if (!SupportedCooldowns.some(c => c.id === id)) {
      if (++custom > 24 || timedBuffIds.includes(id) || !cleanName(item.customName))
        throw Error('Unsupported custom buff.');
      entry.customName = cleanName(item.customName);
    }
    cooldowns[id] = entry;
  }
  if (SupportedCooldowns.some(c => !c.disable && !seen.has(c.id))) throw Error('Incomplete buff list.');
  return {name:cleanName(data.name), layout:{cooldowns, radius:bounded(data.radius,37,43),
    windowScale:bounded(data.windowScale,20,100)}};
}
