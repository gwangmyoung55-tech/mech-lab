/** 전체화면을 켜고 끄는 단추. 문서 전체를 키우므로 화면이 바뀌어도 이어진다. */
export function mountFullscreen(host: HTMLElement): void {
  const button = document.createElement('button')
  button.type = 'button'; button.className = 'full'
  const show = () => { button.textContent = document.fullscreenElement ? '전체화면 끄기' : '전체화면' }
  button.onclick = async () => {
    button.blur() // 전투에서 스페이스가 단추를 다시 누르지 않게
    try {
      await (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen())
    } catch { // 아이폰처럼 기능이 없거나 페이지를 담은 곳이 막은 경우
      button.textContent = '전체화면을 쓸 수 없어요'; button.disabled = true
    }
  }
  // 하나만 두어 떠난 화면의 단추가 쌓이지 않는다. Esc나 F11로 꺼져도 글자를 맞춘다
  document.onfullscreenchange = show
  show(); host.append(button)
}
