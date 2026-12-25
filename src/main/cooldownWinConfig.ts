import srGameData from './games/sr/srGameData.json';
import {
  perfectHarmonyBuffIds, phantomArrowCooldownId, phantomArrowResetId, statSymphonyBuffs,
  vigorBuffId, vigorCooldownId,
} from './games/sr/timedBuffs';

export const DefaultCooldownWinConfig = {
  windowScale : 80,
  radius : 43,
  cooldowns : {
    '2205271' : {
      enable : true,
    },
    [vigorBuffId] : {
      enable : true,
    },
    [phantomArrowResetId] : {
      enable : true,
    },
    ...Object.fromEntries(statSymphonyBuffs.map(({id}) => [id, {enable : true}])),
    [perfectHarmonyBuffIds[0]] : {
      enable : true,
    },
    '2205501' : {
      enable : true,
    },
    '2302421' : {
      enable : true,
    },
    '2300621' : {
      enable : false,
    },
    '3210181' : {
      enable : false,
    },
    '2110111' : {
      enable : false,
    },
    '2205261' : {
      enable : false,
    },
  },
};

const greyColor = '#8e8e8e';
const greenColor = '#6fdb6f';
type CooldownConfig = {
  custom?: boolean;
  id: string;
  settingName: string;
  icon: string;
  bgColor: string;
  fgColor: string;
  showStack?: boolean;
  resetTextOnTimeoutId?: string;
  bIsBuffFromSelf?: boolean;
  duration?: number;
  disable?: boolean;
  reverse?: boolean;
  stackId?: string;
  exCircleId?: string;
  exFgColor?: string;
  exCricleStrokeWidth?: number;
  timerLabel?: string;
  statSymphony?: boolean;
  iconScale?: number;
  rechargeId?: string;
};

const timedBuffColors = {bgColor : '#a6a6a6', fgColor : '#6ee781'};

export const SupportedCooldowns: CooldownConfig[] = [
  {
    id : '2205271',
    resetTextOnTimeoutId : '2205271',
    // name : '神影',
    settingName : srGameData.buff_names['2205271'],
    icon : 'assets/sr/shenYing.png',
    showStack : true,
    bgColor : greenColor,
    fgColor : greyColor,
  },
  {
    id : vigorBuffId,
    settingName : 'Vigor Spike',
    timerLabel : 'Vigor Spike',
    icon : 'assets/sr/vigor-icon.png',
    iconScale : 1 / 0.83,
    rechargeId : vigorCooldownId,
    ...timedBuffColors,
  },
  {
    id : phantomArrowResetId,
    settingName : 'Phantom Arrow',
    timerLabel : 'Phantom Arrow',
    icon : 'assets/sr/mengJian.png',
    iconScale : 1,
    rechargeId : phantomArrowCooldownId,
    ...timedBuffColors,
  },
  ...statSymphonyBuffs.map(({id, label}) => ({
    id,
    settingName : 'Stat Symphony · ' + label,
    timerLabel : label,
    statSymphony : true,
    icon : 'assets/sr/symphony-icon.png',
    iconScale : 1 / 0.60,
    ...timedBuffColors,
  })),
  {
    id : perfectHarmonyBuffIds[0],
    settingName : 'Perfect Harmony',
    timerLabel : 'Perfect Harmony',
    icon : 'assets/sr/symphony-icon.png',
    iconScale : 1 / 0.60,
    ...timedBuffColors,
  },
  {
    id : '2205261',
    // name : 'Tempestrike',
    settingName : srGameData.buff_names['2205261'],
    icon : 'assets/sr/tempestrike.png',
    bgColor : greenColor,
    fgColor : greyColor,
  },
  {
    id : '2205501',
    // name : 'Spiral Flame',
    settingName : srGameData.buff_names['2205501'],
    icon : 'assets/sr/spiralFlame.png',
    bgColor : greenColor,
    fgColor : greyColor,
  },
  {
    id : '2302421',
    // name : '生波',
    settingName : srGameData.buff_names['2302421'],
    icon : 'assets/sr/lifeWave.png',
    bgColor : greenColor,
    fgColor : greyColor,
  },
  {
    id : '2300621',
    resetTextOnTimeoutId : '2300621',
    bIsBuffFromSelf : true,
    // name : '叠伤',
    settingName : srGameData.buff_names['2300621'],
    icon : 'assets/sr/dmgStack.png',
    showStack : true,
    bgColor : greenColor,
    fgColor : greyColor,
  },
  {
    id : '3210181',
    resetTextOnTimeoutId : '3210181',
    bIsBuffFromSelf : true,
    // name : "风龙-被动叠层",
    settingName : srGameData.buff_names['3210181'],
    icon : 'assets/sr/skill_aoyi_skill_icon_072.png',
    showStack : true,
    bgColor : greenColor,
    fgColor : greyColor,
  },
  {
    id : '2110111',
    // name : 'rorola',
    settingName : srGameData.buff_names['2110111'],
    icon : 'assets/sr/skill_aoyi_skill_icon_052.png',
    bgColor : greenColor,
    fgColor : greyColor,
  },
];

type BuffSettings = Record<string, {enable?: boolean; order?: number; customName?: string}>;

export function migrateCooldownSettings(cooldowns: BuffSettings) {
  const migrate = (oldId: string, ids: string[]) => {
    const old = cooldowns[oldId];
    if (!old || old.customName) return;
    ids.forEach((id, index) => {
      if (cooldowns[id]) return;
      const order = Number(old.order);
      cooldowns[id] = {...old, order : Number.isFinite(order) ? order + index / 10 : undefined};
    });
  };
  migrate('3002412', [vigorBuffId]);
  migrate('3051431', statSymphonyBuffs.map(buff => buff.id));
  for (const id of ['2204371', '3002411', '3002412', '3002011', '3051431']) {
    if (!cooldowns[id]?.customName) delete cooldowns[id];
  }
}
