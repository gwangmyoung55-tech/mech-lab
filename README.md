# 메카 조립소 (mech-lab)

다리, 몸통, 무기를 조립해 부대를 만들고 AI와 5분 안팎의 실시간 전투를 하는 웹 게임입니다.

## 실행
```bash
npm install
npm run dev
```
화면에 나온 주소를 PC 브라우저(크롬, 엣지, 사파리, 파이어폭스)로 엽니다. 배포용 파일은 `npm run build`로 `dist/`에 만들어집니다.

## 조작
| 키 | 동작 |
|---|---|
| 1–6 | 유닛 생산 |
| 왼쪽 클릭 · 드래그 | 유닛 선택 (Shift: 추가, 더블클릭: 같은 유닛 모두) |
| 오른쪽 클릭 | 이동, 적이나 기지를 찍으면 공격 |
| A 누르고 클릭 | 싸우며 전진 |
| H | 멈춰서 쏘기 |
| Space | 모든 유닛 선택 |
| Q W E R | 즉시 충전 · 환급 · 소환 · 봉쇄 |
| 방향키, 화면 가장자리, 미니맵 | 화면 이동 |
| 휠 | 확대와 축소 |
| Esc | 일시정지 |

## 모드와 난이도
- **기지전**: 상대 기지를 먼저 부수면 이깁니다. 상대마다 난이도별로 별이 남습니다.
- **버티기**: 점점 커지는 공격을 막습니다. 5번째마다 큰 유닛이 오고, 막아 낸 최고 횟수가 남습니다.
- **특별 규칙**: 공중전만, 와트 2배, 좁은 시야, 8기까지, 스킬 없음 중 하나로 싸웁니다.
- 난이도는 쉬움, 보통, 어려움, 악몽입니다. 어려움까지는 상대도 같은 조건이거나 불리하고, 악몽만 상대 와트가 30% 빨리 찹니다.

## 고치기
- 걸음과 공격 동작: `src/render/motion.ts` · 불꽃과 폭발: `src/render/effects.ts` · 소리 크기: `src/sound.ts`, 파일은 `public/sounds/`
- 난이도와 규칙: `src/data/modes.ts` · 버티기 공격: `src/sim/survival.ts`
- 부품 수치: `src/data/parts.ts` · AI 덱과 성향: `src/data/enemies.ts` · 맵: `src/data/map.ts`
- 전장, 기지, 조립실 받침의 모양: `src/render/scenery.ts`
- 부품 모양: 직접 만든 GLB를 `src/models/`에 넣습니다. [만드는 법](src/models/README.md)
- 규칙은 `src/sim/`에 있고 화면 코드와 분리되어 있습니다.

## 검사
```bash
npm test                      # 규칙 테스트
npm run balance               # AI끼리 자동 대전
npm run balance -- --decks    # 시작 덱과 AI의 자동 대전
npm run balance -- --levels    # 난이도별 승률
npm run balance -- --supports  # 보조 부품끼리 비교
npm run balance -- --survival  # 버티기에서 막아 내는 횟수
npm run e2e                   # 실제 브라우저로 끝까지 조작 (Playwright 필요)
npm run e2e -- 해금            # 이름에 '해금'이 든 검사만
```
