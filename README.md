# korean-filters

korean-filters는 기존 필터가 놓치거나 차단하기 어려운 광고와 추적을 추가로 차단합니다. **다른 국내 광고 차단 필터와 함께 사용하시길 권장합니다.**

광고 차단과 추적 방지를 위해 직접 작성한 규칙을 AdGuard, wBlock, uBlock Origin용 필터로 빌드합니다. 필터만으로 처리하기 어려운 사이트별 동작은 유저스크립트를 통해 처리합니다.

> [!IMPORTANT]
> 차단을 위해 다소 공격적인 규칙을 사용합니다. 일부 사이트에서 정상적인 기능이 동작하지 않을 수 있습니다.

## 필터 구독하기

사용하는 광고차단기 옆의 **GitHub Raw** 링크 주소를 복사해 아래 방법으로 추가하세요. Raw에 연결할 수 없을 때는 같은 행의 jsDelivr 주소를 대신 쓰세요. 두 주소를 모두 등록할 필요는 없습니다.

| 광고차단기 | GitHub Raw (권장) | jsDelivr (대체) | 추가 방법 |
| --- | --- | --- | --- |
| AdGuard | [adguard.txt](https://raw.githubusercontent.com/threepedalguru/korean-filters/dist/adguard.txt) | [adguard.txt](https://cdn.jsdelivr.net/gh/threepedalguru/korean-filters@dist/adguard.txt) | 필터 설정에서 사용자 정의 필터에 URL을 추가합니다. |
| wBlock | [wblock.txt](https://raw.githubusercontent.com/threepedalguru/korean-filters/dist/wblock.txt) | [wblock.txt](https://cdn.jsdelivr.net/gh/threepedalguru/korean-filters@dist/wblock.txt) | 설정에서 `Show All Lists`를 켜고 필터 목록에 URL을 추가합니다. |
| uBlock Origin | [ubo.txt](https://raw.githubusercontent.com/threepedalguru/korean-filters/dist/ubo.txt) | [ubo.txt](https://cdn.jsdelivr.net/gh/threepedalguru/korean-filters@dist/ubo.txt) | 대시보드 → 필터 목록 → 가져오기에 URL을 붙여 넣고 변경사항을 적용합니다. |

### 유저스크립트 설치하기 (선택)

유저스크립트 관리자가 설치된 브라우저에서 [GitHub Raw 설치 링크](https://raw.githubusercontent.com/threepedalguru/korean-filters/dist/korean-filters.user.js)나 [jsDelivr 설치 링크](https://cdn.jsdelivr.net/gh/threepedalguru/korean-filters@dist/korean-filters.user.js)를 열고 설치를 승인하세요. 공통 스크립트는 모든 웹사이트에서 실행됩니다. 어느 링크로 설치해도 자동 업데이트에는 GitHub Raw를 사용합니다.

공통 유저스크립트는 Meta 픽셀과 PostHog의 추적을 차단합니다. 사이트 자체 주소로 이벤트를 보내더라도 SDK 설정이나 요청 형식으로 식별할 수 있으면 전송을 막습니다. 사이트 서버에서 직접 보내는 이벤트는 차단하지 못합니다.

### 업데이트

GitHub Raw는 [jsDelivr의 브랜치 캐시(12시간)](https://github.com/jsdelivr/jsdelivr#caching)보다 변경 사항을 빠르게 반영합니다. 실제 적용 시점은 광고차단기와 유저스크립트 관리자의 갱신 주기에 따라 달라집니다.

직접 빌드하거나 규칙을 추가하려면 [설치와 빌드](docs/setup.md) 또는 [규칙 작성 안내](docs/authoring.md)를 참고하세요.

## 면책조항

이 필터를 사용하여 발생하는 문제에 대해서는 책임을 지지 않습니다.
