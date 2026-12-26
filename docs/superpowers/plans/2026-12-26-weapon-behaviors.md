# 무기 고유 행동 실행 계획

> **For agentic workers:** superpowers:executing-plans로 작업별로 실행한다.

**Goal:** 무기 6종이 저마다 다르게 싸우게 한다.
**Architecture:** 규칙은 `src/sim`에, 상수와 카드 문구는 `src/data/parts.ts`에 둔다. 한 번 쏠 때 'shot' 이벤트는 하나이고 여러 표적은 `aims`에 담는다. 화면은 이벤트와 날아가는 탄(`World.shells`)을 읽어 그린다.
**Spec:** docs/superpowers/specs/2026-12-26-part-behaviors-design.md (1묶음, 조립실, 합격 기준)

## Global Constraints
- 양쪽 진영과 모든 모드에 같은 규칙. 효과는 한 틱의 끝에 한꺼번에 적용해 처리 순서로 유불리가 생기지 않게 한다
- 기지는 붙잡히거나 불타지 않고, 큰 유닛은 붙잡히지 않는다. 안개 속 일은 보이거나 들리지 않는다
- 새 npm 의존성 없음. 작업마다 `npx vitest run`과 `npx tsc --noEmit` 통과 후 커밋

## Review Focus
- 날아가는 미사일의 표적이 죽거나 소환될 때 → 3칸 안의 다른 공중 적, 없으면 빈자리에 떨어짐
- 쌍발포에 공격 명령을 내렸을 때 → 한 포는 반드시 그 적
- 쏜 유닛이 죽은 뒤에도 불은 남고 피해는 그 칸에 기록
- 붙잡힌 유닛을 소환하면 바로 움직임
- 번쩍임과 달아오름이 겹친 뒤 원래 재질로 돌아옴

### Task 1: 규칙
**Files:** `src/data/parts.ts`, `src/sim/{assembly,world,combat,movement,skills,ai}.ts`, `tests/weapons.test.ts`
**Produces:** `Unit.heldUntil/heat/firedAt`, `World.fires`, `Shell.id`, `heatOf(w,u): 0–1`, shot 이벤트의 `aims: { target, to, air, flight, shell }[]`, 'fire' 이벤트
- [ ] 행동마다 실패하는 테스트 → 구현 → 통과 → 커밋

### Task 2: 시험 사격과 조립실
**Files:** `src/sim/testfire.ts`, `src/ui/{lab,compare}.ts`, `src/style.css`, `tests/testfire.test.ts`
**Produces:** `createRange(build, kind, count): { w, shooter, targets }`, `testFire(build)[kind]: { one, all } | null`
- [ ] 실패하는 테스트 → 구현 → 통과 → 커밋

### Task 3: 화면
**Files:** `src/render/{mech,motion,unitView,effects,battleScene,preview}.ts`, `tests/motion.test.ts`
- [ ] 갈라지는 포신, 달아오르는 총열, 붙잡힌 떨림, 갈라지는 미사일, 끝까지 뻗는 빛줄기, 불길 → 장면 촬영으로 확인 → 커밋

### Task 4: 균형과 마무리
- [ ] `npm run balance` 네 가지를 합격 기준에 맞춘다. 40기 화면 준비 시간, e2e, 빌드, README, 전체 자체 검토
