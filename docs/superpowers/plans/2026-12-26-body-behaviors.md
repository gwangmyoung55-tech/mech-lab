# 몸통 고유 행동 실행 계획

> **For agentic workers:** superpowers:executing-plans로 작업별로 실행한다.

**Goal:** 몸통 6종이 저마다 다르게 부대를 돕게 한다.
**Architecture:** 몸통 규칙은 새 파일 `src/sim/bodies.ts`에 모은다. 보초의 나눔(기수, 55%)은 `assemble`이 한 기의 능력치와 `count`로 돌려주고 `spawnBuild`가 함께 내보낸다. 유닛 수는 `Unit.share`(둘이면 0.5, 포탑 0)를 더해 센다. 조합에 `support2`(장사만)를 더한다.
**Spec:** docs/superpowers/specs/2026-12-26-part-behaviors-design.md (3묶음)

## Global Constraints
- 지금 저장된 덱과 기록은 그대로 읽힌다. `support2`가 없으면 빈 칸이다
- 방패는 박격포, 불, 꿰뚫기, 들이받기, 추락, 공중에서 쏜 탄을 막지 못한다
- 포탑은 유닛 수, 환급, 소환, AI의 병력 계산에 들지 않는다

## Review Focus
- 포탑이 다시 부서질 때 또 포탑이 되지 않는다. 풍뎅이+망루는 추락과 포탑이 한 번씩
- 뛰는 중이던 메뚜기+망루는 바위 위에 남지 않는다
- 표식이 붙은 적이 안개로 숨을 때 화면, 미니맵, 클릭, AI가 모두 같은 답을 낸다
- 둘째 보조가 있는 장사에서 다른 몸통으로 바꾸기, 첫 보조 빼기
- 쌍둥이 중 하나만 살았을 때 유닛 수와 환급

### Task 1: 규칙
**Files:** `src/sim/bodies.ts`(새), `src/sim/{assembly,world,combat,vision,movement,legs,skills,ai,survival,testfire}.ts`, `src/progress.ts`, `src/data/parts.ts`, `tests/bodies.test.ts`
### Task 2: 조립실
**Files:** `src/ui/{compare,lab}.ts`, `tests/compare.test.ts`
### Task 3: 화면과 소리
**Files:** `src/render/{mech,unitView,battleScene,effects,preview}.ts`, `src/ui/{battle,battleSound}.ts`, `src/sound.ts`
### Task 4: 균형, 전체 점검, README, 시험판
