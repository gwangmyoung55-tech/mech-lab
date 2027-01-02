export type Mount = 'arm' | 'shoulder' | 'tower'
export type PartKind = 'leg' | 'body' | 'weapon' | 'support'

interface Base { name: string; watt: number; desc: string }
export interface Leg extends Base { load: number; speed: number; hp: number; armor: number; attackBonus?: number; air?: boolean; trait: string }
export interface Body extends Base { mount: Mount; weight: number; hp: number; sight: number; armor: number; trait: string; range?: number; attackBonus?: number; /** 체력과 따로 닳고 다시 차는 보호막 */ shield?: number }
export interface Weapon extends Base {
  mount: Mount; weight: number; attack: number; interval: number; minRange: number; range: number
  splash: number; pierce: number; hitsGround: boolean; hitsAir: boolean
  /** 싸우는 모습. 부품 카드 첫 줄에 크게 쓴다. */
  trait: string
  /** 계속 쏘면 줄어드는 간격의 끝(초) */
  fastest?: number
  /** 한 번에 나가는 발수. 적이 여럿이면 나뉘어 날아간다. */
  salvo?: number
}
export interface Support extends Base { weight: number; hp?: number; attackBonus?: number; sight?: number; armor?: number; speed?: number; range?: number
  /** 공격 간격에 더하는 비율. 음수면 빨리 쏜다 */
  intervalBonus?: number
  /** 1초마다 회복하는 최대 체력의 비율 */
  regen?: number
}

export const LEGS: Record<string, Leg> = {
  hopper: { name: '메뚜기', load: 45, watt: 60, speed: 100, hp: 40, armor: 0, trait: '장애물을 뛰어넘어요', desc: '싸고 빠른 다리' },
  biped: { name: '두발이', load: 60, watt: 90, speed: 80, hp: 80, armor: 3, trait: '걸으면서 쏴요', desc: '무난한 두 다리' },
  crab: { name: '꽃게', load: 90, watt: 120, speed: 55, hp: 150, armor: 2, attackBonus: 0.1, trait: '박히면 멀리 쏴요', desc: '느리지만 공격 +10%' },
  track: { name: '무한궤도', load: 80, watt: 160, speed: 70, hp: 150, armor: 10, trait: '달려들어 밀어내요', desc: '튼튼한 돌격용 다리' },
  dragonfly: { name: '잠자리', load: 40, watt: 115, speed: 105, hp: 40, armor: 0, air: true, trait: '쏘고 물러나요', desc: '가볍고 빠른 비행체' },
  beetle: { name: '풍뎅이', load: 65, watt: 210, speed: 80, hp: 90, armor: 3, air: true, trait: '격추되면 떨어져 터져요', desc: '많이 싣는 비행체' },
  wheel: { name: '외바퀴', load: 55, watt: 95, speed: 70, hp: 60, armor: 2, trait: '곧게 달릴수록 빨라져요', desc: '멀리서 들이닥치는 바퀴' },
  strider: { name: '소금쟁이', load: 50, watt: 80, speed: 90, hp: 90, armor: 0, trait: '적을 돌면서 쏴요', desc: '바닥에 떨어지는 공격을 피하는 다리' },
  centipede: { name: '지네', load: 95, watt: 135, speed: 60, hp: 145, armor: 4, trait: '무엇에도 묶이지 않아요', desc: '밀거나 얼려도 계속 가는 다리' },
  spider: { name: '거미', load: 70, watt: 100, speed: 75, hp: 115, armor: 3, trait: '지나간 자리에 거미줄을 쳐요', desc: '길목을 막아 적을 늦추는 다리' },
  snail: { name: '달팽이', load: 115, watt: 140, speed: 38, hp: 155, armor: 6, trait: '지나간 길로 아군이 빨리 가요', desc: '가장 많이 싣는 느린 다리' },
  lizard: { name: '도마뱀', load: 60, watt: 110, speed: 85, hp: 60, armor: 0, trait: '위급하면 꼬리를 두고 달아나요', desc: '한 번, 꼬리로 적의 눈을 돌리는 다리' },
  moth: { name: '나방', load: 50, watt: 130, speed: 85, hp: 85, armor: 0, air: true, trait: '지나가며 폭탄을 떨어뜨려요', desc: '적의 머리 위를 훑는 비행체' },
  cicada: { name: '매미', load: 55, watt: 145, speed: 90, hp: 95, armor: 2, air: true, trait: '멈추면 땅에 내려앉아요', desc: '앉으면 단단해지고 대공 무기를 피하는 비행체' },
}
export const BODIES: Record<string, Body> = {
  sentry: { name: '보초', mount: 'arm', weight: 15, hp: 220, sight: 9, armor: 2, watt: 70, trait: '둘이 한 조로 나와요', desc: '값싼 기본 몸통' },
  shield: { name: '방패', mount: 'arm', weight: 35, hp: 450, sight: 7, armor: 12, watt: 205, trait: '뒤의 아군을 막아 줘요', desc: '가장 단단한 몸통' },
  herald: { name: '전령', mount: 'shoulder', weight: 10, hp: 160, sight: 13, armor: 0, watt: 60, trait: '맞힌 적을 계속 보여 줘요', desc: '멀리 보는 정찰 몸통' },
  porter: { name: '장사', mount: 'shoulder', weight: 25, hp: 380, sight: 8, armor: 6, watt: 130, trait: '보조 부품을 둘 달아요', desc: '균형 잡힌 몸통' },
  watchtower: { name: '망루', mount: 'tower', weight: 10, hp: 180, sight: 10, armor: 0, watt: 80, trait: '부서져도 포탑으로 남아요', desc: '포를 얹기 좋은 가벼운 몸통' },
  granary: { name: '곳간', mount: 'tower', weight: 35, hp: 490, sight: 7, armor: 5, watt: 240, trait: '다친 아군을 고쳐요', desc: '체력이 가장 높은 몸통' },
  brawler: { name: '싸움꾼', mount: 'arm', weight: 20, hp: 340, sight: 8, armor: 3, watt: 110, trait: '다칠수록 세게 때려요', desc: '체력이 절반 아래면 공격 +50%' },
  turtle: { name: '자라', mount: 'arm', weight: 25, hp: 360, sight: 7, armor: 8, watt: 150, trait: '위급하면 등딱지를 닫아요', desc: '한 번, 4초 동안 피해 -80%' },
  candle: { name: '촛불', mount: 'shoulder', weight: 15, hp: 255, sight: 8, armor: 0, watt: 110, range: 2, attackBonus: 0.15, trait: '제 몸을 태워 멀리 쏴요', desc: '사거리 +2, 공격 +15%, 대신 체력이 닳아요' },
  urchin: { name: '고슴도치', mount: 'arm', weight: 30, hp: 440, sight: 7, armor: 6, watt: 170, trait: '가까이서 맞으면 되갚아요', desc: '4칸 안에서 쏜 적에게 피해 30%' },
  jar: { name: '항아리', mount: 'tower', weight: 20, hp: 200, sight: 8, armor: 2, watt: 140, shield: 200, trait: '쉬면 보호막이 다시 차요', desc: '5초 동안 안 맞으면 보호막 회복' },
  drummer: { name: '북잡이', mount: 'shoulder', weight: 20, hp: 275, sight: 9, armor: 2, watt: 90, trait: '곁의 아군이 빨리 쏴요', desc: '4칸 안의 아군 공격 12% 빨리' },
  goblin: { name: '도깨비', mount: 'shoulder', weight: 10, hp: 260, sight: 9, armor: 2, watt: 90, trait: '다가가기 전엔 안 보여요', desc: '4칸 밖의 적에게 숨음' },
  junker: { name: '고물상', mount: 'tower', weight: 20, hp: 280, sight: 9, armor: 3, watt: 110, trait: '부순 적에서 와트를 주워요', desc: '6칸 안에서 부서진 적 값의 12%' },
  hive: { name: '벌통', mount: 'tower', weight: 35, hp: 380, sight: 8, armor: 4, watt: 190, trait: '드론 둘이 함께 싸워요', desc: '격추돼도 8초 뒤 다시 나오는 드론' },
  marksman: { name: '사수', mount: 'arm', weight: 10, hp: 320, sight: 11, armor: 0, watt: 70, trait: '멈추면 멀리 쏴요', desc: '1.5초 멈춰 있으면 사거리 +2' },
  raccoon: { name: '너구리', mount: 'shoulder', weight: 15, hp: 300, sight: 8, armor: 0, watt: 80, trait: '적이 가까우면 빨라져요', desc: '공격하러 갈 때 6칸 안에 적이 있으면 속도 +40%' },
  can: { name: '깡통', mount: 'tower', weight: 10, hp: 250, sight: 7, armor: 0, watt: 60, trait: '앞에서 부서지면 와트를 돌려줘요', desc: '적과 4칸 안에서 부서지면 유닛 값의 25%' },
  bull: { name: '황소', mount: 'tower', weight: 30, hp: 480, sight: 7, armor: 4, watt: 145, trait: '적의 눈길을 끌어요', desc: '5칸 안의 적이 먼저 노리는 몸통' },
}
export const WEAPONS: Record<string, Weapon> = {
  drill: { name: '드릴주먹', mount: 'arm', weight: 20, attack: 27, interval: 0.8, minRange: 0, range: 2.5, splash: 0, hitsGround: true, hitsAir: false, pierce: 20, watt: 120, trait: '적을 붙잡고 뚫어요', desc: '붙어서 뚫는 돌격 무기' },
  rapid: { name: '속사포', mount: 'arm', weight: 12, attack: 20, interval: 0.6, fastest: 0.3, minRange: 0, range: 6, splash: 0, hitsGround: true, hitsAir: true, pierce: 0, watt: 70, trait: '쏠수록 빨라져요', desc: '싸고 빠른 연사, 방어에 약함' },
  twin: { name: '쌍발포', mount: 'shoulder', weight: 15, attack: 35, interval: 1, minRange: 0, range: 7, splash: 0, hitsGround: true, hitsAir: true, pierce: 5, watt: 90, trait: '두 적을 따로 쏴요', desc: '지상과 공중을 모두 상대' },
  flak: { name: '대공미사일', mount: 'shoulder', weight: 15, attack: 12, salvo: 4, interval: 1.2, minRange: 0, range: 9, splash: 0, hitsGround: false, hitsAir: true, pierce: 10, watt: 100, trait: '네 발이 갈라져 쫓아가요', desc: '공중 전용 유도 미사일' },
  sniper: { name: '저격포', mount: 'tower', weight: 30, attack: 78, interval: 2.8, minRange: 3, range: 13, splash: 0, hitsGround: true, hitsAir: true, pierce: 15, watt: 210, trait: '한 줄을 꿰뚫어요', desc: '시야보다 멀리 쏘는 한 방' },
  mortar: { name: '박격포', mount: 'tower', weight: 25, attack: 48, interval: 2.5, minRange: 4, range: 12, splash: 2, hitsGround: true, hitsAir: false, pierce: 0, watt: 180, trait: '떨어진 자리가 불타요', desc: '뭉친 지상 유닛을 공격' },
  shotgun: { name: '산탄포', mount: 'arm', weight: 20, attack: 62, interval: 1.4, minRange: 0, range: 5, splash: 0, hitsGround: true, hitsAir: false, pierce: 0, watt: 130, trait: '가까울수록 아파요', desc: '바짝 붙어 쏘는 근접 무기' },
  lance: { name: '철갑포', mount: 'arm', weight: 18, attack: 26, interval: 1.2, minRange: 0, range: 7, splash: 0, hitsGround: true, hitsAir: true, pierce: 40, watt: 130, trait: '단단할수록 잘 뚫어요', desc: '방어가 높은 적을 잡는 무기' },
  flame: { name: '화염방사기', mount: 'arm', weight: 18, attack: 13, interval: 0.25, minRange: 0, range: 3.5, splash: 0, hitsGround: true, hitsAir: false, pierce: 5, watt: 120, trait: '앞을 부채꼴로 태워요', desc: '뭉친 적을 가까이서 태우는 무기' },
  hammer: { name: '충격망치', mount: 'arm', weight: 25, attack: 80, interval: 2, minRange: 0, range: 3, splash: 0, hitsGround: true, hitsAir: false, pierce: 10, watt: 150, trait: '충격파로 앞의 적을 휩쓸어요', desc: '땅을 내려쳐 뭉친 적을 한꺼번에 때리는 무기' },
  leech: { name: '흡수포', mount: 'shoulder', weight: 18, attack: 36, interval: 1.1, minRange: 0, range: 6, splash: 0, hitsGround: true, hitsAir: true, pierce: 5, watt: 130, trait: '준 피해만큼 회복해요', desc: '오래 버티며 싸우는 무기' },
  jammer: { name: '교란포', mount: 'shoulder', weight: 12, attack: 36, interval: 1.2, minRange: 0, range: 8, splash: 0, hitsGround: true, hitsAir: true, pierce: 0, watt: 100, trait: '적의 공격을 늦춰요', desc: '강한 적 하나를 묶어 두는 무기' },
  beam: { name: '광선포', mount: 'shoulder', weight: 20, attack: 11.5, interval: 0.25, minRange: 0, range: 8, splash: 0, hitsGround: true, hitsAir: true, pierce: 5, watt: 160, trait: '계속 쏠수록 뜨거워져요', desc: '큰 적 하나를 오래 녹이는 무기' },
  rockets: { name: '로켓다발', mount: 'shoulder', weight: 22, attack: 38, interval: 2.4, salvo: 3, minRange: 3, range: 9, splash: 1.2, hitsGround: true, hitsAir: false, pierce: 0, watt: 140, trait: '세 발이 흩어져 떨어져요', desc: '뭉쳐 선 적에게 쏟아붓는 무기' },
  burst: { name: '파편포', mount: 'tower', weight: 28, attack: 46, interval: 1.6, minRange: 3, range: 10, splash: 1.5, hitsGround: true, hitsAir: true, pierce: 0, watt: 190, trait: '하늘과 땅을 함께 터뜨려요', desc: '섞여 오는 부대를 상대' },
  frost: { name: '냉각포', mount: 'tower', weight: 25, attack: 47, interval: 2.4, minRange: 3, range: 10, splash: 1.8, hitsGround: true, hitsAir: true, pierce: 0, watt: 160, trait: '적을 얼려 느리게 해요', desc: '몰려오는 적을 붙들어 두는 무기' },
  siege: { name: '공성포', mount: 'tower', weight: 40, attack: 200, interval: 5.5, minRange: 6, range: 16, splash: 2.5, hitsGround: true, hitsAir: false, pierce: 10, watt: 320, trait: '느리지만 넓게 부숴요', desc: '기지와 멈춘 부대를 부수는 큰 포' },
  aegis: { name: '방벽탑', mount: 'tower', weight: 25, attack: 0, interval: 8, minRange: 0, range: 4, splash: 0, hitsGround: false, hitsAir: false, pierce: 0, watt: 150, trait: '아군에게 보호막을 씌워요', desc: '공격하지 않고 아군을 지키는 부품' },
  harpoon: { name: '작살포', mount: 'arm', weight: 12, attack: 44, interval: 2.2, minRange: 0, range: 10, splash: 0, hitsGround: true, hitsAir: false, pierce: 10, watt: 90, trait: '줄로 끌어오거나 날아가요', desc: '가벼운 적은 당기고 무거운 적에겐 날아가는 무기' },
  scythe: { name: '그림자낫', mount: 'shoulder', weight: 12, attack: 33, interval: 1, minRange: 0, range: 2, splash: 0, hitsGround: true, hitsAir: false, pierce: 5, watt: 80, trait: '첫 공격이 두 배로 아파요', desc: '적을 바꿔 가며 베는 근접 무기' },
  popgun: { name: '딱총포', mount: 'tower', weight: 12, attack: 28, interval: 0.9, minRange: 0, range: 6, splash: 0, hitsGround: true, hitsAir: true, pierce: 0, watt: 70, trait: '날아오는 포탄을 쏘아 떨어뜨려요', desc: '앞에서 포탄을 막아 주는 싼 무기' },
  saw: { name: '회전톱', mount: 'tower', weight: 20, attack: 21, interval: 0.5, minRange: 0, range: 3, splash: 0, hitsGround: true, hitsAir: false, pierce: 5, watt: 100, trait: '적을 부수면 두 배로 빨리 돌아요', desc: '둘레의 약한 적 여럿을 베는 무기' },
  fist: { name: '날아가는 주먹', mount: 'arm', weight: 22, attack: 34, interval: 2.2, minRange: 0, range: 9, splash: 0, hitsGround: true, hitsAir: false, pierce: 10, watt: 140, trait: '갔다가 돌아오며 때려요', desc: '줄 선 적을 두 번씩 때리는 무기' },
  tracker: { name: '추적포', mount: 'shoulder', weight: 20, attack: 62, interval: 3, minRange: 0, range: 12, splash: 0, hitsGround: true, hitsAir: true, pierce: 10, watt: 150, trait: '아군이 때린 적에게 더 아파요', desc: '다른 아군이 2초 안에 때린 적에게 피해 +40%' },
  wave: { name: '파동포', mount: 'tower', weight: 28, attack: 24, interval: 0.25, minRange: 0, range: 4, splash: 0, hitsGround: true, hitsAir: false, pierce: 5, watt: 150, trait: '적을 바위로 밀어붙여요', desc: '밀린 적이 바위에 부딪히면 다치고 멈추는 무기' },
}
/** 부품 고유 행동의 수치. 거리는 칸, 시간은 초 */
export const TRAITS = {
  /** 드릴주먹이 붙잡는 시간 */
  hold: 1,
  /** 속사포가 한 발마다 줄이는 간격과, 이만큼 쉬면 식는 시간 */
  heatStep: 0.05, heatRest: 1,
  /** 쌍발포가 나눠 쏠 때 한 발의 공격력(함께 쏠 때의 배) */
  split: 16 / 26,
  /** 미사일이 표적을 잃으면 다시 찾는 거리와, 발마다 늦어지는 시간 */
  seek: 3, stagger: 0.1,
  /** 저격포가 꿰뚫는 줄의 반폭과 뒤쪽 피해(배) */
  lineHalf: 0.4, lineDamage: 0.6,
  /** 박격포 불의 반지름, 시간, 초당 피해 */
  fireRadius: 1.5, fireTime: 3, fireDps: 8,
  /** 산탄포가 온전히 아픈 거리와, 사거리 5칸에서의 피해(배) */
  shotNear: 2, shotFar: 5, shotLeast: 0.4,
  /** 철갑포가 상대 방어 1마다 더하는 피해 */
  crack: 0.5,
  /** 흡수포가 준 피해 가운데 회복하는 비율 */
  leech: 0.4,
  /** 기절에 다시 걸리기까지 쉬는 시간(초) */
  stunRest: 3,
  /** 충격망치의 충격파가 퍼지는 각도, 사거리 끝에서 남는 피해(배) */
  quakeArc: 80, quakeFar: 0.6,
  /** 교란포에 맞은 유닛의 공격 간격이 늘어나는 비율과 이어지는 시간 */
  jam: 0.4, jamTime: 2.5,
  /** 냉각포에 맞은 유닛이 느려지는 비율과 이어지는 시간 */
  chill: 0.5, chillTime: 2.5,
  /** 화염방사기의 부채꼴 각도(도)와, 맞은 뒤 더 타는 초당 피해와 시간 */
  flameArc: 60, scorchDps: 8, scorchTime: 2,
  /** 광선포가 같은 적을 쏠 때 가장 세지는 정도(배)와 거기까지 걸리는 시간. 이만큼 쉬면 처음부터 */
  focus: 1.8, focusTime: 3, focusRest: 0.5,
  /** 로켓다발이 흩어지는 반경, 공성포탄이 떨어지기까지의 시간 */
  scatter: 1, siegeFall: 1.5,
  /** 방벽탑의 보호막 양과 이어지는 시간, 적이 이 거리 안에 보일 때만 쓴다, 앞선 아군 뒤로 떨어지는 거리 */
  ward: 60, wardTime: 6, wardAlert: 16, wardBehind: 1.5, wardFollow: 14,
  /** 메뚜기가 떠 있는 시간, 내린 뒤 못 쏘는 시간, 다음 점프까지, 뛰는 최대 거리, 이만큼 짧아져야 뛴다 */
  hopTime: 0.6, hopRest: 0.5, hopEvery: 4, hopFar: 5, hopSaves: 0.7,
  /** 두발이가 걸으며 쏠 때의 속도(배) */
  strafe: 0.8,
  /** 꽃게가 박히는 데와 뽑는 데 걸리는 시간, 박혔을 때의 사거리(배) */
  digAfter: 1, digOut: 0.7, dugRange: 1.2,
  /** 무한궤도의 돌진 거리, 웅크리는 시간, 속도(배), 피해, 미는 거리, 다음 돌진까지 */
  dashNear: 3, dashFar: 6, dashWind: 0.25, dashSpeed: 2.2, dashDamage: 25, dashPush: 1.5, dashEvery: 8,
  /** 잠자리가 물러나는 거리와 간격 */
  sway: 1.2, swayEvery: 1,
  /** 격추된 풍뎅이가 떨어지는 시간, 반지름, 피해 */
  crashTime: 0.6, crashRadius: 1.5, crashDamage: 80,
  /** 외바퀴가 곧게 달려 가장 빨라지는 정도(배)와 거기까지 걸리는 시간, 이보다 크게 꺾으면(도) 처음부터 */
  rollMost: 1.8, rollTime: 2, rollTurn: 45,
  /** 소금쟁이가 표적 둘레를 도는 속도(배) */
  orbit: 0.6,
  /** 거미가 거미줄을 치는 간격, 반지름, 남는 시간, 한 기의 최대 수, 밟은 적이 느려지는 비율 */
  webEvery: 3, webReach: 0.8, webTime: 10, webMost: 3, web: 0.35,
  /** 달팽이 길의 간격, 반지름, 남는 시간, 그 위의 아군이 빨라지는 비율 */
  slimeEvery: 1, slimeReach: 0.9, slimeTime: 8, slime: 0.25,
  /** 도마뱀이 꼬리를 끊는 체력(배), 꼬리의 체력과 시간, 물러나는 거리, 적이 꼬리에 속는 거리 */
  shedUnder: 0.35, shedHp: 80, shedTime: 4, shedFar: 3, shedLure: 5,
  /** 나방의 폭탄: 간격, 떨어지는 시간, 반지름, 피해, 적이 이만큼 안에 있으면 떨어뜨린다 */
  bombEvery: 1.2, bombFall: 0.3, bombRadius: 1, bombDamage: 22, bombAim: 0.6,
  /** 매미가 앉기까지 멈춘 시간, 앉은 동안의 방어, 뜨는 시간 */
  perchAfter: 1.5, perchArmor: 6, perchOut: 0.5,
  /** 보초 한 기의 체력과 공격(배) */
  twinPart: 0.6,
  /** 방패가 지켜 주는 거리, 앞쪽 각도(도), 대신 받는 피해(배) */
  guardReach: 2, guardArc: 120, guardPart: 0.7,
  /** 전령의 표식이 남는 시간 */
  markTime: 6,
  /** 망루가 포탑으로 버티는 시간과 체력(배) */
  turretTime: 6, turretHp: 0.3,
  /** 곳간이 고치는 거리와 초당 회복 */
  healReach: 4, healRate: 12,
  /** 싸움꾼이 화내는 체력(배)과 공격(배) */
  rageUnder: 0.5, rageAttack: 1.5,
  /** 자라가 등딱지를 닫는 체력(배), 닫는 시간, 닫은 동안 받는 피해(배) */
  shutUnder: 0.35, shutTime: 4, shutPart: 0.2,
  /** 촛불이 1초에 태우는 체력(배)과 멈추는 체력(배) */
  melt: 0.005, meltTo: 0.1,
  /** 고슴도치가 되갚는 피해(배)와 거리 */
  thorn: 0.3, thornReach: 4,
  /** 항아리 보호막이 차기까지 쉬는 시간과 1초에 차는 양 */
  jarRest: 5, jarRate: 25,
  /** 북잡이가 닿는 거리, 빨라지는 정도(배), 북을 치는 간격 */
  drumReach: 4, drum: 0.12, drumBeat: 1,
  /** 도깨비가 들키는 거리와, 쏘거나 맞은 뒤 드러나 있는 시간 */
  veilReach: 4, veilShown: 2,
  /** 고물상이 줍는 거리, 부서진 적의 값에서 얻는 몫(배), 적 하나에서 얻는 최대 와트 */
  scrapReach: 6, scrap: 0.12, scrapMost: 40,
  /** 드론: 수, 체력, 공격, 간격, 사거리, 속도, 시야, 벌통에서 나가는 거리, 다시 만드는 시간 */
  drones: 2, droneHp: 50, droneAttack: 12, droneEvery: 1, droneRange: 3, droneSpeed: 120, droneSight: 6, droneReach: 5, droneBuild: 8,
  /** 사수가 조준을 마치는 시간과 늘어나는 사거리 */
  aimAfter: 1.5, aimRange: 2,
  /** 작살 줄: 다시 걸 때까지, 이만큼 더 무거우면 못 끈다, 끌어오는 거리, 날아가는 거리, 날아가다 멈추는 거리 */
  hookEvery: 6, hookHeavier: 10, hookPull: 3, hookFly: 2.5, hookStop: 4,
  /** 그림자낫이 적마다 처음 때릴 때의 피해(배) */
  ambush: 2,
  /** 너구리가 빨라지는 적과의 거리와 정도(배) */
  eagerNear: 6, eager: 0.4,
  /** 깡통이 와트를 돌려받는 적과의 거리, 유닛 값에서 받는 몫(배), 최대 와트 */
  ejectNear: 4, eject: 0.25, ejectMost: 60,
  /** 딱총포가 포탄을 막는 거리와 간격, 공성포탄에 남는 피해(배) */
  parryReach: 4, parryEvery: 3, parryPart: 0.5,
  /** 회전톱이 적을 부순 뒤 빨리 도는 시간과 빠르기(배) */
  spinTime: 3, spinFast: 2,
  /** 날아가는 주먹이 한쪽으로 가는 시간과 길의 반폭 */
  fistFly: 0.4, fistHalf: 0.4,
  /** 추적포가 아군의 공격을 기억하는 시간과 더해지는 피해(배) */
  assistTime: 2, assist: 0.4,
  /** 파동포가 미는 간격과 거리, 바위에 부딪힌 적의 피해와 멈추는 시간 */
  waveEvery: 2, wavePush: 1.2, slamDamage: 40, slamStun: 1,
  /** 황소가 눈길을 끄는 거리와 알리는 간격 */
  tauntReach: 5, tauntBeat: 2,
}
export const SUPPORTS: Record<string, Support> = {
  saver: { name: '절전기', weight: 5, watt: -40, desc: '와트 -40' },
  plate: { name: '장갑판', weight: 10, watt: 0, hp: 120, desc: '체력 +120' },
  amp: { name: '증폭기', weight: 10, watt: 0, attackBonus: 0.15, desc: '공격 +15%' },
  scope: { name: '망원경', weight: 5, watt: 0, sight: 3, desc: '시야 +3' },
  repair: { name: '수리통', weight: 10, watt: 0, regen: 0.005, desc: '2초마다 체력 1% 회복' },
  fin: { name: '방어핀', weight: 5, watt: 20, armor: 5, desc: '방어 +5' },
  dash: { name: '질주기', weight: 5, watt: 0, speed: 20, hp: 60, intervalBonus: 0.04, desc: '속도 +20, 체력 +60, 대신 공격 간격 +4%' },
  overheat: { name: '과열기', weight: 10, watt: 20, intervalBonus: -0.2, speed: -15, desc: '공격 간격 -20%, 대신 속도 -15' },
  barrel: { name: '긴 포신', weight: 10, watt: 0, range: 3, hp: -40, desc: '사거리 +3, 대신 체력 -40' },
  kit: { name: '만능키트', weight: 15, watt: 40, hp: 60, attackBonus: 0.07, armor: 2, speed: 5, desc: '체력 +60, 공격 +7%, 방어 +2, 속도 +5' },
}
export const PARTS = { leg: LEGS, body: BODIES, weapon: WEAPONS, support: SUPPORTS }
export const MOUNT_NAME: Record<Mount, string> = { arm: '팔형', shoulder: '어깨형', tower: '탑형' }

export const STARTING_PARTS = ['hopper', 'biped', 'crab', 'sentry', 'herald', 'porter', 'watchtower', 'rapid', 'twin', 'flak', 'mortar', 'saver']
/** 상점에서 파는 부품 */
export const UNLOCK_ORDER = ['drill', 'scope', 'shotgun', 'dragonfly', 'leech', 'plate', 'sniper', 'burst', 'shield', 'lance', 'track', 'hammer', 'amp', 'flame', 'granary', 'frost', 'beetle', 'jammer', 'fin', 'rockets', 'dash', 'beam', 'repair', 'siege', 'barrel', 'aegis', 'overheat', 'kit', 'brawler', 'turtle', 'candle', 'urchin', 'jar', 'drummer', 'goblin', 'junker', 'hive', 'wheel', 'strider', 'centipede', 'spider', 'snail', 'lizard', 'moth', 'cicada', 'marksman', 'harpoon', 'scythe', 'raccoon', 'popgun', 'saw', 'can', 'fist', 'tracker', 'wave', 'bull']

export const partName = (id: string): string =>
  id === 'drone' ? '드론' : (LEGS[id] ?? BODIES[id] ?? WEAPONS[id] ?? SUPPORTS[id])?.name ?? id
