# 부품 모델 넣기

이 폴더에 `부품id.glb`를 넣으면 그 부품만 직접 만든 모델로 바뀝니다. 파일을 지우면 원래 모양으로 돌아갑니다.
파일이 깨졌거나 이름이 틀리면 기본 모양으로 보이고, 브라우저 콘솔(F12)에 이유가 나옵니다.

부품 68개는 모두 블렌더로 만들었습니다. 만드는 코드는 `scripts/blender/`에 있습니다(사람형 11종은 아래, 나머지는 `arm` 팔형, `shoulder` 어깨형, `tower` 탑형, `legs` 다리, `support` 보조, `base` 기지, `kit` 도구).
`pip install bpy` 뒤 `npm run models -- mortar`(적은 부품만) 또는 `npm run models`(전부)로 다시 만듭니다. 직접 고친 파일을 덮어쓰니 주의하세요.

## Blender로 만든 사람형 부품

사람형 부품 11종(`marksman`, `raccoon`, `can`, `bull`, `harpoon`, `scythe`, `popgun`, `saw`, `fist`, `tracker`, `wave`)의 원본은 `blender/부품id.blend`입니다. Blender로 열어 고치고 저장한 뒤 게임 모델로 내보냅니다(`pip install bpy==5.3.1`이 필요합니다).

- `python scripts/blender/humanoid/build.py --export marksman`: 고친 `.blend`를 그대로 내보냅니다.
- `python scripts/blender/humanoid/build.py marksman`: `scripts/blender/humanoid/parts.py`대로 처음부터 다시 만듭니다. 직접 고친 `.blend`를 덮어쓰니 주의하세요.

틈새 그림자는 정점 색(`Color`)에 구워져 있습니다.

## 파일 이름

| 종류 | 이름 |
|---|---|
| 다리 | `hopper` 메뚜기 · `biped` 두발이 · `crab` 꽃게 · `track` 무한궤도 · `dragonfly` 잠자리 · `beetle` 풍뎅이 · `wheel` 외바퀴 · `strider` 소금쟁이 · `centipede` 지네 · `spider` 거미 · `snail` 달팽이 · `lizard` 도마뱀 · `moth` 나방 · `cicada` 매미 |
| 몸통 | `sentry` 보초 · `shield` 방패 · `herald` 전령 · `porter` 장사 · `watchtower` 망루 · `granary` 곳간 · `brawler` 싸움꾼 · `turtle` 자라 · `candle` 촛불 · `urchin` 고슴도치 · `jar` 항아리 · `drummer` 북잡이 · `goblin` 도깨비 · `junker` 고물상 · `hive` 벌통 · `marksman` 사수 · `raccoon` 너구리 · `can` 깡통 · `bull` 황소 |
| 무기 | `drill` 드릴주먹 · `rapid` 속사포 · `twin` 쌍발포 · `flak` 대공미사일 · `sniper` 저격포 · `mortar` 박격포 · `shotgun` 산탄포 · `lance` 철갑포 · `leech` 흡수포 · `burst` 파편포 · `flame` 화염방사기 · `hammer` 충격망치 · `jammer` 교란포 · `frost` 냉각포 · `beam` 광선포 · `rockets` 로켓다발 · `siege` 공성포 · `aegis` 방벽탑 · `harpoon` 작살포 · `scythe` 그림자낫 · `popgun` 딱총포 · `saw` 회전톱 · `fist` 날아가는 주먹 · `tracker` 추적포 · `wave` 파동포 |
| 보조 | `saver` 절전기 · `plate` 장갑판 · `amp` 증폭기 · `scope` 망원경 · `repair` 수리통 · `fin` 방어핀 · `dash` 질주기 · `overheat` 과열기 · `barrel` 긴 포신 · `kit` 만능키트 |

예: 속사포는 `rapid.glb`

## 방향과 원점

앞은 **+Z**, 위는 **+Y**입니다. 원점 (0, 0, 0)이 붙는 자리가 됩니다.
Blender에서는 앞을 **-Y**, 위를 **+Z**로 만들고 내보낼 때 `+Y Up`을 켜 두면 맞습니다.

| 부품 | 원점 | 만드는 개수 |
|---|---|---|
| 다리 | 바닥 가운데 | 전체 |
| 몸통 | 몸통 바닥 가운데 | 전체 |
| 드릴주먹, 속사포, 산탄포, 철갑포, 화염방사기, 충격망치, 작살포, 날아가는 주먹 | 몸통 옆면, 높이의 55% | +X쪽 하나 (반대쪽은 자동으로 뒤집음) |
| 쌍발포, 대공미사일, 흡수포, 교란포, 광선포, 로켓다발, 그림자낫, 추적포 | 몸통 윗면의 옆 모서리 | +X쪽 하나 (자동으로 뒤집음) |
| 저격포, 박격포, 파편포, 냉각포, 공성포, 방벽탑, 딱총포, 회전톱, 파동포, 망원경, 긴 포신 | 몸통 윗면 가운데 | 전체 |
| 장갑판 | 몸통 옆면, 높이의 42% | +X쪽 하나 (자동으로 뒤집음) |
| 방어핀 | 몸통 옆면, 높이의 95% | +X쪽 하나 (자동으로 뒤집음) |
| 절전기, 증폭기, 수리통, 질주기, 과열기, 만능키트 | 몸통 뒷면 가운데 | 전체 (-Z쪽으로 뻗게) |

## 크기

다른 부품이 붙는 자리는 고정이라 아래 크기에 맞춰야 틈이 안 생깁니다.
Blender 단위는 그대로, Blockbench에서는 **16을 곱한 값**으로 만듭니다(내보내기 배율이 기본값 16일 때).

| 다리 | 윗면 높이 |
|---|---|
| hopper | 0.78 |
| biped | 0.76 |
| crab, track, beetle | 0.46 |
| dragonfly | 0.42 |
| wheel | 0.74 |
| strider | 0.62 |
| centipede | 0.46 |
| spider | 0.66 |
| snail, moth | 0.44 |
| lizard | 0.59 |
| cicada | 0.455 |

높이는 무기와 보조 부품이 붙는 기준입니다. 머리나 어깨는 이보다 높거나 낮을 수 있습니다.

| 몸통 | 높이 | 가운데에서 옆면까지 | 가운데에서 뒷면까지 |
|---|---|---|---|
| sentry | 0.52 | 0.22 | 0.30 |
| shield | 0.52 | 0.36 | 0.22 |
| herald | 0.38 | 0.16 | 0.14 |
| porter | 0.55 | 0.37 | 0.36 |
| watchtower | 0.50 | 0.20 | 0.24 |
| granary | 0.56 | 0.36 | 0.38 |
| brawler | 0.46 | 0.32 | 0.22 |
| turtle | 0.50 | 0.34 | 0.40 |
| candle | 0.42 | 0.20 | 0.17 |
| urchin | 0.48 | 0.34 | 0.31 |
| jar | 0.50 | 0.29 | 0.29 |
| drummer | 0.42 | 0.24 | 0.18 |
| goblin | 0.40 | 0.20 | 0.20 |
| junker | 0.49 | 0.33 | 0.23 |
| hive | 0.50 | 0.34 | 0.29 |
| marksman | 0.46 | 0.20 | 0.16 |
| raccoon | 0.46 | 0.23 | 0.18 |
| can | 0.50 | 0.19 | 0.17 |
| bull | 0.56 | 0.34 | 0.26 |

## 진영색

이름이 `team`으로 시작하는 재질이나 그룹은 아군이면 파랑, 적이면 빨강으로 칠해집니다.
텍스처나 재질 색이 있으면 진영색에 곱해지므로 어둡게 칠하면 진영색도 어두워집니다. 보통은 흰색이나 밝은 회색으로 칠해 두세요.

재질에 발광(Emission)을 넣고 이름을 `team_glow`처럼 지으면 그 부분이 진영색으로 빛납니다.

## 움직이는 다리와 금속

- 다리 모델에서 `legA`(+X쪽), `legB`(-X쪽) 그룹은 걸을 때, `wingA`, `wingB` 그룹은 날 때 따로 움직입니다. 그룹의 원점이 도는 축입니다. 어느 쪽을 묶는지는 `src/render/mech.ts`의 `LEG_PIECES`를 따릅니다. 도마뱀의 `tail` 그룹은 걸을 때 흔들리고, 끊기면 따로 떨어집니다.
- 무기 모델에서는 `gun` 그룹만 쏠 때 움직이고 나머지는 몸통에 고정됩니다. 드릴은 이 그룹의 원점을 축으로 돕니다.
- 이런 그룹이 없으면 부품 전체가 한 덩어리로 움직입니다.
- 재질의 Metallic이 0.5 이상이고 Roughness가 0.9보다 작으면 금속처럼 햇빛에 반짝입니다.

## 주의

- 텍스처를 안에 담은 `.glb` 한 파일로 내보내세요. Draco 같은 압축은 끄세요.
- 모델 안의 애니메이션은 재생되지 않습니다. 발사 반동 같은 게임의 움직임은 모델에도 적용됩니다.
- 유닛이 많이 나오니 단순하게 만드세요. 텍스처와 투명이 없고 금속 거칠기(Roughness)가 같은 재질은 게임이 한 번에 그려서 가볍습니다.
- 모양만 바뀝니다. 공격력 같은 수치는 `src/data/parts.ts`에 있습니다.
