## 작업 규칙 준수 (비공개 사용자 규칙)

@PERSONAL.md 파일을 읽고 준수하세요.



## 작업별 안내

| 하려는 작업 | 먼저 읽을 문서 |
| --- | --- |
| 개발 환경을 준비하고 처음 빌드하기 | [설치와 시작](docs/setup.md) |
| 광고·추적 차단 필터나 유저스크립트 추가하기 | [규칙 작성](docs/authoring.md) · [에이전트 공용 adblock-author 스킬](.agents/skills/adblock-author/SKILL.md) |
| 요청 차단과 화면 변화를 검사하기 | [검증](docs/verification.md) |
| 광고·추적이 남거나 정상 콘텐츠가 사라지는 문제 고치기 | [문제 해결](docs/troubleshooting.md) |
| 사용하지 않는 도메인과 규칙 정리하기 | [유지보수](docs/maintenance.md) |

## 공통 원칙

- 로그인 없이 재현할 수 있는 공개 자료만 사용하세요. 개인정보나 인증 정보는 명령과 파일에 넣지 마세요.
- 규칙과 스크립트는 `sites/<host>/` 또는 `global/`의 원본을 수정하세요. `dist/`는 빌드 결과입니다.
- 변경 후 `pnpm check`를 실행하세요. 화면을 바꿨다면 `pnpm inspect <host>`로 광고와 정상 콘텐츠를 모두 확인하세요.
- 요청 없이 Git 스테이징, 커밋, 푸시, 브랜치 변경을 하지 마세요.
