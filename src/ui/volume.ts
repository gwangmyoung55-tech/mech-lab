import type { Sound } from '../sound.ts'

/** 음소거 단추와 음량 막대 */
export function mountVolume(host: HTMLElement, sound: Sound): void {
  host.classList.add('volume')
  host.innerHTML = '<button type="button" aria-label="음소거"></button><input type="range" min="0" max="100" aria-label="음량">'
  const button = host.querySelector('button')!, range = host.querySelector('input')!
  const show = () => {
    const { muted, volume } = sound.settings, off = muted || volume === 0
    button.textContent = off ? '소리 꺼짐' : '소리 켜짐'
    button.setAttribute('aria-pressed', String(off))
    range.value = String(muted ? 0 : Math.round(volume * 100))
  }
  button.onclick = e => {
    e.stopPropagation()
    const off = sound.settings.muted || sound.settings.volume === 0
    sound.set({ muted: !off, volume: sound.settings.volume || 0.7 })
    show(); sound.play('select')
  }
  range.oninput = () => { sound.set({ volume: Number(range.value) / 100, muted: false }); show() }
  range.onchange = () => sound.play('select')
  range.onpointerup = () => range.blur() // 전투에서 방향키가 막대 대신 화면을 움직이게
  show()
}
