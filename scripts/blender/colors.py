"""부품마다의 고유색. 진영색(team)과 진영색 빛(team_glow)은 편을 알려 주니 몸통과 다리에서는 바꾸지 않는다"""
# ── 무기: 성격이 같으면 같은 색. (칠, 포인트, 빛 바탕, 빛)
FAMILY = {
    'strike': (0xf5a300, 0x17191c, 0xffc040, 0xff9000), 'shadow': (0x5714c4, 0xa64dff, 0xe09cff, 0xa828ff), 'fire': (0xf03c00, 0x741400, 0xffa030, 0xff5000),
    'frost': (0x00b39c, 0x044f4a, 0x80fff0, 0x00d8c0), 'gunner': (0xc8801c, 0x435a10, 0xffd860, 0xe09a00), 'hunter': (0x74cc00, 0x1d4f0c, 0xd0ff60, 0x80e800),
}
COLORS = {id: family for family, ids in {
    'strike': 'fist drill hammer saw can', 'shadow': 'scythe leech jammer', 'fire': 'flame rockets mortar siege', 'frost': 'frost wave beam aegis',
    'gunner': 'rapid shotgun twin popgun burst raccoon', 'hunter': 'sniper tracker flak lance harpoon',
}.items() for id in ids.split()}
FAMILY['bull'] = (0xff7010, 0x6e4622, 0xffa030, 0xff5000); COLORS['bull'] = 'bull'  # 붉은 장갑은 빨간 편과 헷갈린다
# 모양을 만들 때 적은 재질을 고유색 재질로 바꿔 칠한다: {부품: {적힌 재질: 칠할 재질}}
_glow = {'team_glow': 'spark', 'amber': 'spark'}
SWAP = {id: dict(_glow) for id in COLORS}
for id, look in {  # 흰색, 금색, 회색 장갑이 무엇이 되는지
    'rapid': 'paint paint trim', 'shotgun': 'trim paint trim', 'twin': 'paint paint trim', 'burst': 'paint paint trim', 'flame': 'paint paint -', 'rockets': 'trim paint -',
    'mortar': 'paint paint -', 'siege': 'paint paint -', 'sniper': 'paint trim -', 'flak': 'paint paint trim', 'lance': 'paint trim -', 'leech': 'paint trim -', 'jammer': 'paint trim -',
    'beam': 'paint trim -', 'frost': 'paint paint trim', 'aegis': 'paint trim -', 'drill': 'trim paint -', 'hammer': 'paint paint -',
}.items(): SWAP[id].update({k: v for k, v in zip(('shell', 'gold', 'armor'), look.split()) if v != '-'})
SWAP['flame']['steel'] = 'trim'; SWAP['frost']['visor'] = 'spark'; SWAP['flak']['steel'] = 'paint'

# ── 몸통과 다리: (밝은 칠, 짙은 장갑). 짙은 뼈대는 장갑 색을 더 어둡게 해서 쓴다
BUILDS = {
    'sentry': (0xf2d9a0, 0x8a1f33), 'shield': (0xe09a24, 0x7a4a1e), 'brawler': (0xff6a10, 0x6a1c1c), 'turtle': (0x9ccc1a, 0x2f6a2a), 'urchin': (0xc850ff, 0x4a2480),
    'porter': (0xf5a300, 0x70501a), 'herald': (0x18d0d8, 0x145f6a), 'candle': (0xffc070, 0x7a3010), 'drummer': (0xf0a040, 0x7c3a1c), 'goblin': (0xb860ff, 0x4f2484),
    'watchtower': (0xf08a10, 0x525f22), 'granary': (0x38d080, 0x1f6a48), 'jar': (0xf0a860, 0x964e24), 'junker': (0xf0a000, 0x8a4618), 'hive': (0xffb400, 0x7e5608),
    'hopper': (0xa4d820, 0x44701f), 'biped': (0xf2d9a0, 0x6e5a34), 'crab': (0xff9a30, 0x8e4c18), 'track': (0xf5a300, 0x5c6626), 'dragonfly': (0x20d8c0, 0x10666a),
    'beetle': (0xd8b020, 0x2e6e3c), 'wheel': (0xff7010, 0x6a3214), 'strider': (0xe0e040, 0x586420), 'centipede': (0xff8020, 0x6a2850), 'spider': (0xd048ff, 0x4c2478),
    'snail': (0xf0a860, 0x80502c), 'lizard': (0xb4e430, 0x2f7034), 'moth': (0xf0b858, 0x80603c), 'cicada': (0x58e8b0, 0x2a6450),
}
KEEP_GOLD = 'sentry shield goblin'.split()
for id, (paint, trim) in BUILDS.items():
    FAMILY[id] = (paint, trim, 0xffffff, 0xffffff); COLORS[id] = id
    SWAP[id] = {'shell': 'paint', 'armor': 'trim', 'dark': 'base', **({} if id in KEEP_GOLD else {'gold': 'paint'})}
for id in 'track wheel beetle cicada junker'.split(): SWAP[id]['steel'] = 'trim'  # 회색 장갑이 거의 없는 부품
for id in ('raccoon', 'bull'): SWAP[id].update({'armor': 'trim', 'dark': 'base'})

def own(id):
    """이 부품만의 재질 값"""
    if id not in COLORS: return {}
    paint, trim, light, glow = FAMILY[COLORS[id]]; deep = sum(int((trim >> s & 255) * .5) << s for s in (16, 8, 0))
    return {'paint': (paint, 1, .5, 0), 'trim': (trim, 1, .5, 0), 'base': (deep, 1, .5, 0), 'spark': (light, 0, 1, glow)}
