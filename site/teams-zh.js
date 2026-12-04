'use strict';
// Stable ESPN team IDs keep translations consistent across fixture/history refreshes.
// Unknown future teams retain their source name until a verified translation is added.
(() => {
  const names = {
  "espn:101": {
    "zh": "巴列卡诺",
    "en": "Rayo Vallecano",
    "aliases": ""
  },
  "espn:102": {
    "zh": "比利亚雷亚尔",
    "en": "Villarreal",
    "aliases": ""
  },
  "espn:103": {
    "zh": "AC米兰",
    "en": "AC Milan",
    "aliases": "米兰"
  },
  "espn:10388": {
    "zh": "埃尔弗斯堡",
    "en": "SV Elversberg",
    "aliases": "艾禾斯堡"
  },
  "espn:104": {
    "zh": "罗马",
    "en": "AS Roma",
    "aliases": ""
  },
  "espn:105": {
    "zh": "亚特兰大",
    "en": "Atalanta",
    "aliases": ""
  },
  "espn:1068": {
    "zh": "马德里竞技",
    "en": "Atlético Madrid",
    "aliases": "马竞"
  },
  "espn:107": {
    "zh": "博洛尼亚",
    "en": "Bologna",
    "aliases": ""
  },
  "espn:109": {
    "zh": "佛罗伦萨",
    "en": "Fiorentina",
    "aliases": ""
  },
  "espn:110": {
    "zh": "国际米兰",
    "en": "Internazionale",
    "aliases": "国米"
  },
  "espn:111": {
    "zh": "尤文图斯",
    "en": "Juventus",
    "aliases": ""
  },
  "espn:112": {
    "zh": "拉齐奥",
    "en": "Lazio",
    "aliases": ""
  },
  "espn:113": {
    "zh": "莱切",
    "en": "Lecce",
    "aliases": ""
  },
  "espn:114": {
    "zh": "那不勒斯",
    "en": "Napoli",
    "aliases": ""
  },
  "espn:11420": {
    "zh": "RB莱比锡",
    "en": "RB Leipzig",
    "aliases": "莱比锡红牛"
  },
  "espn:115": {
    "zh": "帕尔马",
    "en": "Parma",
    "aliases": ""
  },
  "espn:118": {
    "zh": "乌迪内斯",
    "en": "Udinese",
    "aliases": ""
  },
  "espn:119": {
    "zh": "维罗纳",
    "en": "Hellas Verona",
    "aliases": ""
  },
  "espn:122": {
    "zh": "科隆",
    "en": "FC Cologne",
    "aliases": ""
  },
  "espn:124": {
    "zh": "多特蒙德",
    "en": "Borussia Dortmund",
    "aliases": ""
  },
  "espn:125": {
    "zh": "法兰克福",
    "en": "Eintracht Frankfurt",
    "aliases": ""
  },
  "espn:126": {
    "zh": "弗赖堡",
    "en": "SC Freiburg",
    "aliases": ""
  },
  "espn:127": {
    "zh": "汉堡",
    "en": "Hamburg SV",
    "aliases": ""
  },
  "espn:131": {
    "zh": "勒沃库森",
    "en": "Bayer Leverkusen",
    "aliases": ""
  },
  "espn:132": {
    "zh": "拜仁慕尼黑",
    "en": "Bayern Munich",
    "aliases": ""
  },
  "espn:133": {
    "zh": "沙尔克04",
    "en": "Schalke 04",
    "aliases": ""
  },
  "espn:134": {
    "zh": "斯图加特",
    "en": "VfB Stuttgart",
    "aliases": ""
  },
  "espn:137": {
    "zh": "云达不莱梅",
    "en": "Werder Bremen",
    "aliases": ""
  },
  "espn:138": {
    "zh": "沃尔夫斯堡",
    "en": "VfL Wolfsburg",
    "aliases": "狼堡"
  },
  "espn:1538": {
    "zh": "莱万特",
    "en": "Levante",
    "aliases": ""
  },
  "espn:160": {
    "zh": "巴黎圣日耳曼",
    "en": "Paris Saint-Germain",
    "aliases": ""
  },
  "espn:165": {
    "zh": "南特",
    "en": "Nantes",
    "aliases": ""
  },
  "espn:166": {
    "zh": "里尔",
    "en": "Lille",
    "aliases": ""
  },
  "espn:167": {
    "zh": "里昂",
    "en": "Lyon",
    "aliases": ""
  },
  "espn:169": {
    "zh": "雷恩",
    "en": "Stade Rennais",
    "aliases": ""
  },
  "espn:170": {
    "zh": "特鲁瓦",
    "en": "Troyes",
    "aliases": ""
  },
  "espn:172": {
    "zh": "欧塞尔",
    "en": "AJ Auxerre",
    "aliases": ""
  },
  "espn:174": {
    "zh": "摩纳哥",
    "en": "AS Monaco",
    "aliases": ""
  },
  "espn:175": {
    "zh": "朗斯",
    "en": "Lens",
    "aliases": ""
  },
  "espn:17530": {
    "zh": "威尼斯",
    "en": "Venezia",
    "aliases": ""
  },
  "espn:176": {
    "zh": "马赛",
    "en": "Marseille",
    "aliases": ""
  },
  "espn:177": {
    "zh": "梅斯",
    "en": "Metz",
    "aliases": ""
  },
  "espn:179": {
    "zh": "图卢兹",
    "en": "Toulouse",
    "aliases": ""
  },
  "espn:180": {
    "zh": "斯特拉斯堡",
    "en": "Strasbourg",
    "aliases": ""
  },
  "espn:239": {
    "zh": "都灵",
    "en": "Torino",
    "aliases": ""
  },
  "espn:243": {
    "zh": "塞维利亚",
    "en": "Sevilla",
    "aliases": ""
  },
  "espn:244": {
    "zh": "皇家贝蒂斯",
    "en": "Real Betis",
    "aliases": ""
  },
  "espn:2502": {
    "zh": "尼斯",
    "en": "Nice",
    "aliases": ""
  },
  "espn:2572": {
    "zh": "科莫",
    "en": "Como",
    "aliases": ""
  },
  "espn:268": {
    "zh": "门兴格拉德巴赫",
    "en": "Borussia Mönchengladbach",
    "aliases": ""
  },
  "espn:2697": {
    "zh": "勒芒",
    "en": "Le Mans",
    "aliases": ""
  },
  "espn:270": {
    "zh": "圣保利",
    "en": "St. Pauli",
    "aliases": ""
  },
  "espn:273": {
    "zh": "洛里昂",
    "en": "Lorient",
    "aliases": ""
  },
  "espn:2922": {
    "zh": "赫塔费",
    "en": "Getafe",
    "aliases": ""
  },
  "espn:2925": {
    "zh": "卡利亚里",
    "en": "Cagliari",
    "aliases": ""
  },
  "espn:2950": {
    "zh": "美因茨",
    "en": "Mainz",
    "aliases": ""
  },
  "espn:306": {
    "zh": "赫尔城",
    "en": "Hull City",
    "aliases": ""
  },
  "espn:3236": {
    "zh": "勒阿弗尔",
    "en": "Le Havre AC",
    "aliases": ""
  },
  "espn:3263": {
    "zh": "热那亚",
    "en": "Genoa",
    "aliases": ""
  },
  "espn:3307": {
    "zh": "帕德博恩",
    "en": "SC Paderborn 07",
    "aliases": ""
  },
  "espn:331": {
    "zh": "布莱顿",
    "en": "Brighton & Hove Albion",
    "aliases": ""
  },
  "espn:337": {
    "zh": "布伦特福德",
    "en": "Brentford",
    "aliases": ""
  },
  "espn:349": {
    "zh": "伯恩茅斯",
    "en": "AFC Bournemouth",
    "aliases": ""
  },
  "espn:357": {
    "zh": "利兹联",
    "en": "Leeds United",
    "aliases": ""
  },
  "espn:359": {
    "zh": "阿森纳",
    "en": "Arsenal",
    "aliases": ""
  },
  "espn:360": {
    "zh": "曼联",
    "en": "Manchester United",
    "aliases": "曼彻斯特联 曼彻斯特联队"
  },
  "espn:361": {
    "zh": "纽卡斯尔联",
    "en": "Newcastle United",
    "aliases": ""
  },
  "espn:362": {
    "zh": "阿斯顿维拉",
    "en": "Aston Villa",
    "aliases": ""
  },
  "espn:363": {
    "zh": "切尔西",
    "en": "Chelsea",
    "aliases": ""
  },
  "espn:364": {
    "zh": "利物浦",
    "en": "Liverpool",
    "aliases": ""
  },
  "espn:366": {
    "zh": "桑德兰",
    "en": "Sunderland",
    "aliases": ""
  },
  "espn:367": {
    "zh": "托特纳姆热刺",
    "en": "Tottenham Hotspur",
    "aliases": "热刺"
  },
  "espn:368": {
    "zh": "埃弗顿",
    "en": "Everton",
    "aliases": ""
  },
  "espn:370": {
    "zh": "富勒姆",
    "en": "Fulham",
    "aliases": ""
  },
  "espn:371": {
    "zh": "西汉姆联",
    "en": "West Ham United",
    "aliases": ""
  },
  "espn:373": {
    "zh": "伊普斯维奇",
    "en": "Ipswich Town",
    "aliases": ""
  },
  "espn:3751": {
    "zh": "埃尔切",
    "en": "Elche",
    "aliases": ""
  },
  "espn:379": {
    "zh": "伯恩利",
    "en": "Burnley",
    "aliases": ""
  },
  "espn:380": {
    "zh": "狼队",
    "en": "Wolverhampton Wanderers",
    "aliases": "伍尔弗汉普顿"
  },
  "espn:382": {
    "zh": "曼城",
    "en": "Manchester City",
    "aliases": "曼彻斯特城"
  },
  "espn:384": {
    "zh": "水晶宫",
    "en": "Crystal Palace",
    "aliases": ""
  },
  "espn:3841": {
    "zh": "奥格斯堡",
    "en": "FC Augsburg",
    "aliases": ""
  },
  "espn:388": {
    "zh": "考文垂",
    "en": "Coventry City",
    "aliases": ""
  },
  "espn:393": {
    "zh": "诺丁汉森林",
    "en": "Nottingham Forest",
    "aliases": ""
  },
  "espn:3956": {
    "zh": "比萨",
    "en": "Pisa",
    "aliases": ""
  },
  "espn:3997": {
    "zh": "萨索洛",
    "en": "Sassuolo",
    "aliases": ""
  },
  "espn:4007": {
    "zh": "蒙扎",
    "en": "Monza",
    "aliases": ""
  },
  "espn:4050": {
    "zh": "克雷莫内塞",
    "en": "Cremonese",
    "aliases": ""
  },
  "espn:4057": {
    "zh": "弗罗西诺内",
    "en": "Frosinone",
    "aliases": ""
  },
  "espn:598": {
    "zh": "柏林联合",
    "en": "1. FC Union Berlin",
    "aliases": ""
  },
  "espn:6418": {
    "zh": "海登海姆",
    "en": "1. FC Heidenheim 1846",
    "aliases": ""
  },
  "espn:6851": {
    "zh": "巴黎足球俱乐部",
    "en": "Paris FC",
    "aliases": "巴黎FC"
  },
  "espn:6997": {
    "zh": "布雷斯特",
    "en": "Brest",
    "aliases": ""
  },
  "espn:7868": {
    "zh": "昂热",
    "en": "Angers",
    "aliases": ""
  },
  "espn:7911": {
    "zh": "霍芬海姆",
    "en": "TSG Hoffenheim",
    "aliases": ""
  },
  "espn:83": {
    "zh": "巴塞罗那",
    "en": "Barcelona",
    "aliases": "巴萨"
  },
  "espn:84": {
    "zh": "马略卡",
    "en": "Mallorca",
    "aliases": ""
  },
  "espn:85": {
    "zh": "塞尔塔",
    "en": "Celta Vigo",
    "aliases": ""
  },
  "espn:86": {
    "zh": "皇家马德里",
    "en": "Real Madrid",
    "aliases": "皇马"
  },
  "espn:87": {
    "zh": "桑坦德竞技",
    "en": "Racing Santander",
    "aliases": ""
  },
  "espn:88": {
    "zh": "西班牙人",
    "en": "Espanyol",
    "aliases": ""
  },
  "espn:89": {
    "zh": "皇家社会",
    "en": "Real Sociedad",
    "aliases": ""
  },
  "espn:90": {
    "zh": "拉科鲁尼亚",
    "en": "Deportivo",
    "aliases": ""
  },
  "espn:92": {
    "zh": "皇家奥维耶多",
    "en": "Real Oviedo",
    "aliases": ""
  },
  "espn:93": {
    "zh": "毕尔巴鄂竞技",
    "en": "Athletic Club",
    "aliases": ""
  },
  "espn:94": {
    "zh": "瓦伦西亚",
    "en": "Valencia",
    "aliases": ""
  },
  "espn:96": {
    "zh": "阿拉维斯",
    "en": "Alavés",
    "aliases": ""
  },
  "espn:97": {
    "zh": "奥萨苏纳",
    "en": "Osasuna",
    "aliases": ""
  },
  "espn:9812": {
    "zh": "赫罗纳",
    "en": "Girona",
    "aliases": ""
  },
  "espn:99": {
    "zh": "马拉加",
    "en": "Málaga",
    "aliases": ""
  }
};
  const byEnglish = new Map(Object.values(names).map(v => [v.en.toLowerCase(), v.zh]));
  window.MATCHDAY_I18N = Object.freeze({
    team(team) {
      const entry = names[team.id];
      return {...team, nameOriginal: team.nameOriginal || team.name,
        name: entry?.zh || team.name, searchAliases: entry?.aliases || ''};
    },
    recordNames(value) {
      return String(value ?? '').split(' vs ').map(name => byEnglish.get(name.toLowerCase()) || name).join(' vs ');
    }
  });
})();
