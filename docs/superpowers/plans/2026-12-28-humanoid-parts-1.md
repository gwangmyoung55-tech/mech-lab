# 사람형 새 부품 1묶음 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 싼 새 부품 7종(작살포, 사수, 그림자낫, 너구리, 딱총포, 회전톱, 깡통)을 규칙, 사람형 모델, 소리까지 갖춰 상점에서 살 수 있게 한다.

**Architecture:** 수치는 `src/data/parts.ts`의 표와 `TRAITS`에, 몸통 규칙은 `src/sim/bodies.ts`, 끌기와 이동은 `src/sim/legs.ts`, 명중 규칙은 `src/sim/combat.ts`에 둔다. 모델은 Blender로 만든다(`scripts/blender/parts.py`가 `blender/<id>.blend`와 `src/models/<id>.glb`를 만든다). 파일이 없을 때의 도형은 `src/render/mech.ts`에 둔다.

**Tech Stack:** TypeScript, three.js, vitest, Blender 5.3(bpy), earshot(소리)

**Spec:** docs/superpowers/specs/2026-12-28-humanoid-parts-design.md

## Global Constraints

- 기존 부품의 수치, 규칙, 모델 파일(`src/models/*.glb`)은 바꾸지 않는다. 다른 대화에서 고친다. 새 모델은 `python scripts/blender/build.py <새 id>`로만 만든다.
- 부품의 수치와 카드 첫 줄은 스펙의 표를 그대로 쓴다.
- 원작 특유의 뿔 장식, 얼굴, 문양, 배색을 가져오지 않는다.
- 모델은 몸통 삼각형 4,000개, 한쪽 무기 1,300개 이하(탑 무기는 2,500개)이고 `team` 재질과 빛나는 재질을 가진다.
- 상대 덱(`enemies.ts`, `WAVE_POOL`)은 그대로 둔다.
- 새 id는 `UNLOCK_ORDER` 맨 뒤에 붙인다.

## Review Focus

1. 끌려가는 길에 바위가 있을 때: 바위 앞에서 멈추고 안에 끼지 않는다. (Task 2)
2. 후퇴 명령 중인 작살포가 무거운 적을 맞혔을 때: 적에게 날아가지 않는다. (Task 2)
3. 사수가 박힌 꽃게를 달았을 때: 두 사거리가 겹치지 않는다. (Task 1)
4. 와트가 거의 가득 찼을 때 깡통이 부서진 경우: 1000을 넘지 않는다. (Task 6)
5. 새 탑형 몸통에 기존 큰 포를 달았을 때: 머리와 겹치지 않는다. (Task 6)

---

### Task 1: 사수의 규칙

**Files:** Modify `src/data/parts.ts`, `src/sim/world.ts`, `src/sim/legs.ts`, `src/sim/combat.ts`, `src/ui/compare.ts` · Test `tests/humanoid-1.test.ts`

**Interfaces:** Produces `Unit.stood: number`(제힘으로 움직이지 않은 시간), `aimed(u: Unit): boolean`(`legs.ts`), `TRAITS.aimAfter = 1.5`, `TRAITS.aimRange = 2`, 몸통 이벤트 `act: 'aim'`

- [ ] 실패하는 테스트: 1.5초 전에는 `reach(u)`가 사거리 그대로, 뒤에는 +2. 움직이면 바로 돌아온다. 꽃게에서는 `max(사거리 + 2, 사거리 × 1.2)`.
- [ ] `npx vitest run tests/humanoid-1.test.ts` → FAIL
- [ ] 구현: `move()`에서 자리가 바뀌었거나 `busy()`이면 `stood = 0`, 아니면 `+= TICK`. 옆 유닛에 밀린 것은 세지 않는다.
- [ ] 다시 실행 → PASS, 커밋

### Task 2: 작살포의 규칙

**Files:** Modify `src/data/parts.ts`, `src/sim/world.ts`, `src/sim/legs.ts`, `src/sim/combat.ts`, `src/ui/labels.ts` · Test 같은 파일

**Interfaces:** Produces `reel(w: World, u: Unit, t: Unit): void`(`legs.ts`), `Unit.hookReady: number`, 다리 이벤트 `act: 'hook'`(id는 끌리거나 날아간 유닛), `TRAITS.hookEvery = 6, hookHeavier = 10, hookPull = 3, hookFly = 2.5, hookStop = 4`

- [ ] 실패하는 테스트: 가벼운 적은 3칸 끌려온다. 무거운 적에게는 공격하러 가는 중일 때만 2.5칸 날아가고 4칸 앞에서 멈춘다. 6초 안의 다음 명중은 피해만 준다. 지네와 큰 유닛은 끌리지 않는다. 이동·제자리 지키기 명령에서는 날아가지 않는다. 바위 너머로 끌지 않는다. 기지에는 피해만 준다.
- [ ] FAIL 확인 → 기존 `knock`과 `slide()`로 구현 → PASS → 커밋

### Task 3: 사수와 작살포의 모습과 소리

**Files:** Create `scripts/blender/{kit,parts,build}.py`, `blender/*.blend` · Modify `src/render/{mech,motion,effects,battleScene,preview}.ts`, `src/sound.ts`, `src/models/README.md`, `README.md` · Create `src/models/{marksman,harpoon}.glb`, `public/sounds/{shot-harpoon,hook}.mp3`

- [ ] 기본 도형과 모델을 만든다. 사수: 머리, 가슴, 허리, 어깨 장갑. 작살포: 위팔, 팔꿈치, 아래팔, 손, 손목 발사대.
- [ ] 줄은 쏠 때의 궤적(`tracer`)으로 0.35초 남긴다. 사수가 조준을 마치면 발밑에 고리가 한 번 퍼진다.
- [ ] `npm test`와 `npm run build` → 통과. 여러 각도와 다리로 찍어 본다. 커밋
- [ ] **멈춤:** 그림을 사용자에게 보여 주고 비율과 느낌을 확인받는다. 아래 모델은 그 답을 따른다.

### Task 4: 그림자낫과 너구리

**Interfaces:** Produces `Unit.slashed: number[]`(이미 벤 유닛 번호), `TRAITS.ambush = 2, chaseNear = 6, chaseSpeed = 0.4`

- [ ] 실패하는 테스트: 적마다 첫 피해만 2배이고 기지는 아니다. 너구리는 `attackMove`·`attack` 중 보이는 적이 6칸 안이면 1.4배로 걷고, `move`에서는 그대로다.
- [ ] FAIL → 구현 → PASS → 모델, 소리, 효과 → 커밋

### Task 5: 딱총포와 회전톱

- [ ] 실패하는 테스트: 딱총포는 0.5칸 앞의 적을 맞힌다. 회전톱은 3칸 안의 지상 적 셋과 기지를 같은 틱에 온전한 피해로 때리고, 3칸 밖과 공중은 못 때린다.
- [ ] FAIL → 구현(회전톱은 화염방사기처럼 `fire()`에서 `seen`을 돌며 `strike`) → PASS → 모델, 소리, 효과 → 커밋

### Task 6: 깡통과 등에 메는 자리

**Interfaces:** Produces `Size.set?: number`(윗면 장착 자리를 뒤로 물리는 거리, `mech.ts`), `eject(w: World, dead: Unit): void`(`bodies.ts`), `TRAITS.eject = 0.25, ejectMost = 60`

- [ ] 실패하는 테스트: 부서지면 값의 25%, 최대 60을 받고 1000을 넘지 않는다. 환급으로 없어지면 받지 않는다. `set`이 있는 몸통에서 탑 무기, 망원경, 긴 포신, 총구가 같은 거리만큼 뒤로 간다.
- [ ] FAIL → 구현 → PASS → 모델, 소리, 효과. 탑형 무기 전부를 달아 찍어 머리와 겹치지 않는지 본다 → 커밋

### Task 7: 균형과 마무리

- [ ] `scripts/balance.ts`의 `FRAMES`, `RIGS`에 스펙의 대표 조합을 더해 잰다. 새 무기와 몸통의 평균 승률이 35–65%가 되도록 수치를 고친다. 대표 조합만 뽑는 덱은 상대 덱 어느 것에도 65%를 넘지 않는다.
- [ ] `npm test`, `npm run build`, `npm run e2e` → 통과. README의 부품 표를 고친다 → 커밋, 푸시
