# 다리 고유 행동 실행 계획

> **For agentic workers:** superpowers:executing-plans로 작업별로 실행한다.

**Goal:** 다리 6종이 저마다 다르게 움직이며 싸우게 한다.
**Architecture:** 다리 규칙은 새 파일 `src/sim/legs.ts`에 모으고 `step`이 `act` 앞뒤로 부른다. 상수는 `TRAITS`에 둔다. 화면은 유닛 상태(`hop`, `dug`, `dash`)와 'leg' 이벤트를 읽어 그린다.
**Spec:** docs/superpowers/specs/2026-12-26-part-behaviors-design.md (2묶음)

## Global Constraints
- 직접 내린 명령이 고유 행동보다 먼저다. 새 명령은 돌진과 물러남을 끊는다. 떠 있는 메뚜기는 내린 뒤 따른다
- 기지는 밀리지 않고, 큰 유닛과 박힌 꽃게는 밀리지 않는다. 밀려도 바위 속에 들어가지 않는다
- 안개 속 일은 보이거나 들리지 않는다. 새 npm 의존성 없음

## Review Focus
- 뛰는 도중 새 명령, 소환, 붙잡힘 → 바위 위에 멈추지 않는다
- 돌진 중 표적이 죽거나 길이 막힘 → 돌진을 그치고 평소대로 싸운다
- 꽃게가 박힌 채 이동 명령을 받음 → 0.7초 뒤 움직인다
- 잠자리가 '멈춰서 쏘기' 명령을 받음 → 물러나지 않는다
- 풍뎅이가 떨어지는 동안 판이 끝남 → 오류 없이 끝난다

### Task 1: 규칙
**Files:** `src/sim/legs.ts`(새), `src/sim/{world,movement,combat,skills}.ts`, `src/data/parts.ts`, `tests/legs.test.ts`
- [ ] 행동마다 실패하는 테스트 → 구현 → 통과 → 커밋

### Task 2: 화면과 소리, 조립실 카드
**Files:** `src/render/{motion,unitView,battleScene,effects}.ts`, `src/ui/{lab,battleSound}.ts`, `src/sound.ts`, `tests/motion.test.ts`
- [ ] 실패하는 테스트 → 구현 → 장면 촬영 → 커밋

### Task 3: 균형과 마무리
- [ ] 자동 대전 네 가지, 40기 시간, e2e, 빌드, README, 자체 검토, 시험판
