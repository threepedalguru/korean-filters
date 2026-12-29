// dogdrip의 D&AD 광고 자리는 Ad-Shield와 별개로 남는다. 필터 목록을 쓰지 않는
// 유저스크립트에서도 빈 광고 영역이 자리를 차지하지 않도록 DOM에서 제거한다.
const SELECTOR = '.ddnad, .clayerbox-left, .clayerbox-left-ad, .clayerbox-right-ad';

function removeAdSlots() {
  for (const element of document.querySelectorAll(SELECTOR)) element.remove();
}

const style = document.createElement('style');
style.textContent = `${SELECTOR}{display:none!important}`;
(document.head ?? document.documentElement)?.appendChild(style);
removeAdSlots();

new MutationObserver(removeAdSlots).observe(document, { childList: true, subtree: true });
