# 사람이 타는 기체 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 부품을 조립한 유닛이 사람이 타고 조종하는 기체로 보이게 한다.

**Architecture:** 생성 스크립트에 머리·팔·조종석 공용 함수를 두고 부품별 모델을 다시 만든다. 화면 코드는 붙는 자리만 바꾼다.

**Tech Stack:** Three.js, TypeScript, Vitest, Playwright

**Spec:** docs/superpowers/specs/2026-12-28-piloted-mecha-design.md

## Global Constraints
- `src/sim`, `src/data`는 바꾸지 않는다. 사출과 파일럿 모습은 넣지 않는다
- 진영색은 `team` 재질. 금속 재질은 metalness 1, roughness 0.5
- `src/models/README.md`의 자리와 크기 표를 함께 고친다

## Review Focus
- 바꾼 몸통에 아직 안 바꾼 무기를 달 때: 떠 있거나 파묻히지 않는다
- 장사에 보조 부품 둘: 조종석과 겹치지 않는다
- 망원경·긴 포신: 머리를 뚫지 않는다
- 망루가 포탑으로 남을 때: 다리 없이도 어색하지 않다
- 적 빨강: 위에서 본 전투 거리에서 아군과 구분된다

### Task 1: 견본 3기
**Files:** `scripts/scifi-models.mjs`, `src/render/mech.ts`, `src/models/{biped,sentry,porter,watchtower,rapid,twin,sniper}.glb`, `tests/models.test.ts`, `tests/piloted.test.ts`
**Produces:** 팔형 `head(root, x, y, z, k, style)`(style은 몸통 id), `upperArm`, `forearm`, `ribs`, `belly`, `hatch`, `cockpit` / 어깨형·탑형 `canopy(root, a, b, c, d, bars)`, `ladder`, `hull` / 재질 `SHELL` `SHADE` `CANOPY`
- [ ] 총구가 총 모델 끝에 있는지 보는 테스트를 쓰고 실패를 확인
- [ ] 모델과 붙는 자리를 바꾸고 전체 테스트 통과
- [ ] 전후 비교 그림, 위에서 본 양 진영 그림
- [ ] **사용자 확인. 여기서 멈춘다**

Task 2부터는 블렌더(`scripts/blender/mechs.py`, `pip install bpy`)로 만들고, 옮긴 부품은 `scripts/scifi-models.mjs`에서 지운다. 방패·싸움꾼·자라·고슴도치 머리는 `scifi-models.mjs`의 `head`를 바탕으로 옮긴다.

### Task 2: 팔형 몸통과 무기
몸통 shield brawler turtle urchin, 무기 drill shotgun lance flame hammer. 몸통은 `head`의 제 style을, 무기는 `upperArm`과 `forearm`을 쓴다.
### Task 3: 어깨형 몸통과 무기
몸통 herald candle drummer goblin, 무기 flak leech jammer beam rockets. 머리와 팔 없이 어깨 사이에 `canopy`. 유리의 모양과 자리를 몸통마다 달리한다.
### Task 4: 탑형 몸통과 무기
몸통 granary jar junker hive, 무기 mortar burst frost siege aegis. 머리와 팔 없이 포 아래에 `canopy` 관제실. 몸통마다 창의 모양을 달리한다.
### Task 5: 다리와 보조 부품
다리 13종은 구조를 지키고 색과 허리 이음만 맞춘다. 보조 10종은 조종석과 머리를 피해 붙인다.
### Task 6: 점검
모든 조합의 키 0.8–2.5, 유닛 40기 전투의 프레임 시간을 바꾸기 전과 비교, `npm run build`, `npm run e2e -- --trace off`.

Task 2–5는 저마다 총구 테스트에 새 무기를 더하고, 모델을 만들고, 비교 그림을 찍고, 전체 테스트가 통과하면 커밋한다. 견본에서 정해진 모양에 맞춰 세부를 채운다.
