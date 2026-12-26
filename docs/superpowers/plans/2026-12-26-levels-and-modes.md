# 난이도와 모드 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans.

**Goal:** 난이도 4단계, 버티기, 특별 규칙전을 같은 전투 위에 얹는다.
**Architecture:** `World.rules`(규칙표)를 sim이 읽고, `createMatch(match, deck, seed)`가 모드·난이도를 규칙표와 상대 조종자로 바꾼다. 화면과 밸런스 스크립트가 같은 함수를 쓴다.
**Spec:** docs/superpowers/specs/2026-12-26-levels-and-modes-design.md

## Global Constraints
- `src/sim`은 DOM/Three 없음. 상대 import는 `.ts`. AI는 `visibleEnemies`로 본 것만 안다.
- 규칙을 주지 않은 `createWorld(decks, seed)`는 기존과 완전히 같은 결과. 40기 틱 평균 5ms 이하.
- 화면 글은 한국어 해요체. 1280×720에서 잘림과 넘침 없음.

## Review Focus
1. 기존 저장(beaten만 있음) → 잃는 것 없이 별로 옮겨짐 (Task 1)
2. 비행 다리가 없는데 공중전 선택, 또는 덱에 공중 유닛 없음 → 시작 불가와 이유 (Task 3)
3. 버티기 출현 지점에 진을 침 → 다른 방향에서 계속 옴 (Task 2)
4. 버티기 중 포기 → 기록이 남음 (Task 2)
5. 버티기에서 적 기지 자리를 공격 명령 → 이동으로 처리, 멈추지 않음 (Task 2)

### Task 1: 난이도
Files: `src/data/modes.ts`(LevelId, LEVELS, Match), `src/sim/match.ts`, world/ai/enemies/progress/lab/battle/result, `scripts/balance.ts`, `tests/levels.test.ts`
- [ ] 테스트 → 실패 → 구현 → 통과: 와트 속도, 쉬움의 첫 출발과 스킬 금지, 어려움의 상성 생산과 후퇴, 보이지 않는 적에 무반응, 저장 이전, 별과 해금
- [ ] `npm run balance -- --levels`로 합격 기준 확인, 커밋, 플레이 페이지 갱신
### Task 2: 버티기
Files: `src/sim/survival.ts`, `src/data/modes.ts`, 화면, `tests/survival.test.ts`
- [ ] 테스트 → 실패 → 구현 → 통과: 공격 일정, 5번째 큰 유닛, 막은 횟수, 기지 없음, 기록과 해금
- [ ] `npm run balance -- --survival`, 커밋, 갱신
### Task 3: 특별 규칙
Files: `src/data/modes.ts`(RULES), world/skills/vision, 화면, `tests/rules.test.ts`
- [ ] 테스트 → 실패 → 구현 → 통과: 규칙 5개가 양쪽에 적용, 공중전 잠금과 덱 검사
- [ ] 브라우저 검사, README, 커밋, 갱신
