var encounters = {};
var encounterStats = {};
var nextSequence = 0;
var currentEncounter = 0;
function getDmgDataTest()
{
    const testDmgData = require('./damageSample.json');
    for (let i = 0; i < testDmgData.length; i++)
    {
        if (testDmgData[i].sequence == nextSequence)
        {
            let d = testDmgData.slice(i, testDmgData.length);
            nextSequence = testDmgData[testDmgData.length-1].seq + 1;
            return d;
        }
    }
    return [];
}

function processDmgData(dmgData)
{
    for (let i = 0; i < dmgData.length; i++)
    {
        let dmg = dmgData[i];
        let encounter = dmg.encounter;

        if (currentEncounter != dmg.encounter)
        {
            let endTime = new Date();
            if (encounters[currentEncounter]) encounters[currentEncounter]._endTime = endTime;
            if (encounterStats[currentEncounter]) encounterStats[currentEncounter]._endTime = endTime;
            currentEncounter = dmg.encounter;
        }

        let instigator = dmg.log.SourceEntity.Name;
        let entry = {
            'encounter': dmg.encounter,
            'ts': dmg.log.Time,
            'type': dmg.log.SourceEntity.Type,
            'className': dmg.log.SourceEntity.ClassName,
            'skillName': dmg.log.SkillName,
            'damage': dmg.log.Damage,
            'heal': dmg.log.Heal,
            'shield': dmg.log.Shield,
            'crit': dmg.log.Crit,
            'front': dmg.log.FrontAttack,
            'back': dmg.log.BackAttack,
            'counter': dmg.log.Counter,
        };
        if (!encounters[encounter])
        {
            encounters[encounter] = {
                '_startTime': entry.ts,
                '_endTime': null
            };
            encounterStats[encounter] = {
                '_startTime': entry.ts,
                '_endTime': null
            };
        }
        if (!encounters[encounter][instigator])
        {
            encounters[encounter][instigator] = [];
            encounterStats[encounter][instigator] = {
                'type': entry.type,
                'className': entry.className,
                'damage': 0,
                'heal': 0,
                'shiled': 0,
                'hits': 0,
                'crits': 0,
                'front': 0,
                'back': 0,
                'counter': 0
            };
        }
        encounters[encounter][instigator].push(entry);
        encounterStats[encounter][instigator].damage += entry.damage;
        encounterStats[encounter][instigator].heal += entry.heal;
        encounterStats[encounter][instigator].shiled += entry.shield;
        encounterStats[encounter][instigator].hits += entry.damage == 0 ? 0 : 1;
        encounterStats[encounter][instigator].crits += entry.crit ? 1 : 0;
    }
}

function main()
{
    //setTimeout(() => {
        let dmgData = getDmgDataTest();
        processDmgData(dmgData);
    //}, 500);
    console.log(encounterStats);
}

main();
