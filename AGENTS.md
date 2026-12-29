## 작업 규칙 준수 (비공개 사용자 규칙)

@PERSONAL.md 파일을 읽고 준수하세요.

## 프로젝트 목표

AI 에이전트를 활용해 새로 등장하거나 노출 방식이 바뀐 광고에 빠르게 대응합니다. 기존 국내 광고 차단 필터가 놓치거나 차단하기 어려운 광고와 추적을 우선 다룹니다.

## 작업별 안내

| 하려는 작업 | 먼저 읽을 문서 |
| --- | --- |
| 개발 환경을 준비하고 처음 빌드하기 | [설치와 시작](docs/setup.md) |
| 광고·추적 차단 필터나 유저스크립트 추가하기 | [규칙 작성](docs/authoring.md) · [에이전트 공용 adblock-author 스킬](.agents/skills/adblock-author/SKILL.md) |
| 요청 차단과 화면 변화를 검사하기 | [검증](docs/verification.md) |
| 광고·추적이 남거나 정상 콘텐츠가 사라지는 문제 고치기 | [문제 해결](docs/troubleshooting.md) |
| 사용하지 않는 도메인과 규칙 정리하기 | [유지보수](docs/maintenance.md) |

## 공통 원칙

- 필터를 추가하기 전에 [FilteringDev/filterslists-KO](https://github.com/FilteringDev/filterslists-KO)에서 이미 제공하는지 확인하세요. 해당 필터로 차단되는 광고나 추적에 대해서는 별도 규칙을 추가하지 마세요.
- 로그인 없이 재현할 수 있는 공개 자료만 사용하세요. 개인정보나 인증 정보는 명령과 파일에 넣지 마세요.
- 규칙과 스크립트는 `sites/<등록 도메인>/` 또는 `global/`의 원본을 수정하세요. `news.naver.com`은 `sites/naver.com/`, `www.mk.co.kr`은 `sites/mk.co.kr/`에 두되 필터와 `page`에는 실제 호스트를 유지하세요. `dist/`는 빌드 결과입니다.
- 변경 후 `pnpm check`를 실행하세요. 화면을 바꿨다면 `pnpm inspect <host>`로 광고와 정상 콘텐츠를 모두 확인하세요.
- 요청 없이 Git 스테이징, 커밋, 푸시, 브랜치 변경을 하지 마세요.
