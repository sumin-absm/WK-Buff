import srGameData from './games/sr/srGameData.json';

export const DefaultCooldownWinConfig = {
  windowScale : 80,
  radius : 43,
  cooldowns : {
    '2205271' : {
      enable : true,
    },
    '3002412' : {
      enable : true,
    },
    '3002411' : {
      enable : true,
    },
    '3002011' : {
      enable : false,
    },
    '3051431' : {
      enable : true,
    },
    '2205501' : {
      enable : false,
    },
    '2302421' : {
      enable : true,
    },
    '2204371' : {
      enable : false,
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
const redColor = '#FF3737';
export const SupportedCooldowns = [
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
    id : '2204371',
    // name : '无尽苦寒',
    settingName : srGameData.buff_names['2204371'],
    icon : 'assets/sr/wujinkuhan.png',
    bgColor : greenColor,
    fgColor : greyColor,
  },
  {
    id : '3002412',
    stackId : '3002411',
    // this is the reset id
    exCircleId : '3002413',
    resetTextOnTimeoutId : '3002413',
    // name : '梦箭',
    settingName : srGameData.buff_names['3002412'],
    icon : 'assets/sr/mengJian.png',
    // duration : 7000,
    reverse : true,
    bgColor : greyColor,
    fgColor : greenColor,
    exFgColor : redColor,
    exCricleStrokeWidth : 5,
  },
  {
    id : '3002011',
    // name : '幻冲',
    settingName : srGameData.buff_names['3002011'],
    icon : 'assets/sr/chongCi.png',
    reverse : true,
    bgColor : greyColor,
    fgColor : greenColor,
  },
  {
    id : '3051431',
    // name : 'Windknight X4',
    settingName : srGameData.buff_names['3051431'],
    icon : 'assets/sr/specialAttkEnhCrit.png',
    bgColor : greenColor,
    fgColor : greyColor,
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
