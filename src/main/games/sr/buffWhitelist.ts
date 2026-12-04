// clang-format off
type MinMaxFn = { min: number; max : number; fn?: (x: any) => boolean; };
type WhitelistEntry = number | MinMaxFn;
// clang-format on

const buffWhitelist: WhitelistEntry[] = [
  // maybe windknight buffs?
  // {min : 2205000, max : 2205999},

  31201,  // 风姿卓绝

  2205561,  // 风怒
  2205161,  // 风怒
  2205591,  // 追击之力
  2205261,  // 风雷破击
  2205271,  // 神影
  2205501,  // Spiral Flame

  2204371,  // 无尽苦寒

  3002411,  // 梦幻之箭Stacks
  3002412,  // 梦幻之箭CD
  3002413,  // 梦幻之箭 reset CD
  3002011,  // 幻想冲击CD
  2302421,  // 生命波动
  2300621,  // 伤害叠加

  // food items should be 2032xxx
  // serum should be 2033xxx
  {
    min : 2032003,
    max : 2033999,
    fn : (x) => {
      // buffId ends with xxxx0 are the generic buff, should not track
      return x % 10 != 0;
    }
  },

  // Imagines buff
  {
    min : 2110000,
    max : 2110999,
    fn : (x) => {
      // 共鸣飘灵魂特效
      // this is for the effect after summoning imagine, should not track
      return x != 2110093;
    }
  },

  3200003,  //"铁牙-被动触发",
  3200010,  //"激进黯影剑士-被动强化",
  3200012,  //"鱼人法师-被动",
  3200013,  //"变异肉山-被动-触发",
  3200018,  //"火巫师哥布林-被动",
  3200021,  //"污染蟹蛛被动-触发",
  3200022,  //"山贼斥候-被动",
  3200023,  //"雷光野猪-被动",
  3200024,  //"飓风哥布林-被动",
  3200027,  //"姆克狂战士-被动",

  3051431,  //"特攻暴击概率增加生效",
  3210181,  //"风龙-被动叠层",

  829372,  // Marker 1
  829373,  // Marker 2
  829374,  // Marker 3

  // S3 raids
  829318,  // Raid tether mechanic

  829306,  // stay away
  829307,  // stay away

  // enable everything
  // {min : 0, max : 9999999},
];

export const buffRequireFireMatchTarget = [
  // Lifewave fireUuid needs to match targetId, otherwise there are some events that has 10s
  // duration and is wrong?
  2302421,  // lifewave
  3002413,  // 梦幻之箭 reset CD
];

const staticBuffWhitelist = [];
export function getBuffWhitelist() {
  if (staticBuffWhitelist.length > 0) return staticBuffWhitelist;

  for (const wl of buffWhitelist) {
    if (typeof (wl) == 'number') {
      staticBuffWhitelist.push(wl);
    } else {
      const e = wl as MinMaxFn;
      let buffId = e.min;
      for (let buffId = e.min; buffId <= e.max; buffId++) {
        let bIsInWhiteList = true;
        if (e.fn) {
          bIsInWhiteList = e.fn(buffId);
        }
        if (bIsInWhiteList) {
          staticBuffWhitelist.push(buffId);
        }
      }
    }
  }

  return staticBuffWhitelist;
}
