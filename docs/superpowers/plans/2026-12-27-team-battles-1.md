# 팀전과 각개전투 1묶음 실행 계획

**Goal:** 큰 구멍 맵에서 2:2 팀전과 4명 각개전투를 끝까지 할 수 있게 한다.
**Architecture:** `side`는 편 번호, `owner`와 `from`은 지휘관 번호(`Who`)다. 와트·기지·덱은 지휘관별(`w.players[who]`), 적·아군 판정은 편별이다. 기지전은 두 편에 지휘관 하나씩인 특별한 경우다.
**Spec:** `docs/superpowers/specs/2026-12-27-team-battles-design.md`

## Global Constraints
- 바꾸기 전에 기록한 11판(기지전 6, 특별 규칙 4, 버티기 1)의 지문이 끝까지 같아야 한다.
- 새 npm 의존성 없음. `src/sim`은 화면을 모르고, 같은 씨앗이면 같은 결과.
- 예전 저장은 그대로 읽는다.

## Review Focus
- 한 틱에 기지 여럿이 함께 부서짐 → 순위와 승패가 처리 순서에 좌우되지 않는다.
- 부서진 기지를 향해 가던 유닛, 날아가던 탄, 공격 명령 → 멈춰 서거나 오류가 나지 않는다.
- 각개전투에서 제삼자의 시야·표식·드러남이 새지 않는다.
- 내가 탈락한 뒤의 화면 조작 → 명령이 먹지 않고, 지켜보거나 나갈 수 있다.
- 예전 저장의 `last`에 맵과 자리가 없음 → 기본값으로 채운다.

## Tasks
1. **바탕**(`world.ts`, 새 `bases.ts`, `vision.ts`, `combat.ts`, `skills.ts`, `bodies.ts`, `legs.ts`, `status.ts`, `wings.ts`, `data/map.ts`): 지휘관 여럿, 탈락, 순위, 사냥 보상, 마지막 결판. 테스트 `tests/commanders.test.ts`
2. **AI와 신호**(`ai.ts`, 새 `signals.ts`, `match.ts`, `data/modes.ts`): 갈 곳 고르기, 신호 듣기, 답하기. 테스트 `tests/allies.test.ts`
3. **저장과 보상**(`progress.ts`, `shop.ts`). 테스트 `tests/big-battles.test.ts`
4. **화면**(`battleScene.ts`, `scenery.ts`, `battle.ts`, `lab.ts`, `result.ts`, 소리 `signal`)
5. **균형**(`scripts/balance.ts --big`), 성능, 전체 점검, README, 시험판
