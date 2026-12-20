# AhBi_Share_OneClick v1.6.0

[![Version](https://img.shields.io/badge/version-v1.6.0-4f46e5?style=flat-square)](https://github.com/ahbiyout-all/AhBiShare-OneClick/releases/latest)
[![Platform](https://img.shields.io/badge/Windows-7%20SP1%20~%2011%2026H2%20(x64)-0284c7?style=flat-square)](#배포-에디션-안내)
[![License](https://img.shields.io/badge/license-MIT-16a34a?style=flat-square)](LICENSE)
[![Docs](https://img.shields.io/badge/docs-docs%2FREADME.md-0f766e?style=flat-square)](docs/README.md)

**한국어** | [English](README.en.md) · [최신 릴리즈 다운로드](https://github.com/ahbiyout-all/AhBiShare-OneClick/releases/latest) · [패치 노트](docs/PATCH_NOTES.md) · [공식 문서 허브](docs/README.md)

Windows 컴퓨터 간 공유폴더 개설(메인 PC)과 원격 드라이브 연결(클라이언트 PC), Windows 10·11 호스트–클라이언트 SMB 정책 불일치 자동 정렬, 사용장소별 암호화 프로필(`.location.json`) 일괄 적용, Windows 7/8/8.1 구형 OS 호환 브릿지·오프라인 USB 키트 생성, 그리고 `<appDir>/backup` 자동 암호화 백업·시점 복원을 클릭 한 번으로 해결하는 **독립형 웹 / Electron 포터블 애플리케이션**입니다.

---

## 📦 배포 에디션 안내 (`v1.6.0`)

| 배포 파일명 | 권장 환경 | 특징 |
| :--- | :--- | :--- |
| **`AhBi_Share_OneClick_v1.6.0.exe`** | Windows 10 / 11 (x64) | 표준 단일 포터블 실행 파일 (Electron · 무설치 USB 휴대 실행) |
| **`AhBi_Share_OneClick-Lite_v1.6.0.exe`** | Windows 10 / 11 (x64, WebView2) | **Tauri v2 WebView2** 네이티브 초경량 포터블 (~6–8 MB 단일 EXE) |
| **`AhBi_Share_OneClick-Lite-Setup_v1.6.0.exe`** | Windows 10 / 11 (x64, WebView2) | **Tauri v2 WebView2** 경량 Inno Setup 설치형 (WebView2 사전 확인 포함) |
| **`AhBi_Share_OneClick_Win7_v1.6.0.exe`** | Windows 7 SP1 / 8 / 8.1 (x64) | 구형 OS 전용 Electron 21 기반 호환 포터블 빌드 |
| **`AhBi_Share_OneClick-Setup_v1.6.0.exe`** | Windows 7 ~ 11 (x64) | 표준 Electron Inno Setup 설치형 (바로가기·바탕 화면·방화벽 자동 등록) |

---

## ✨ 주요 기능

- **메인 PC (원클릭 공유폴더 개설)**:
  - 네트워크 프로필 개인(Private) 전환, Windows 방화벽 TCP `445`·`139` 인바운드 허용, `LanmanServer`·`FDResPub`·`fdPHost`·`SSDPSrv` 서비스 자동 가동
  - **무비밀번호 간편 모드** 및 **보안 계정 모드**(사무실 표준 5종 숫자 암호 프리셋 `PresetPasswordGrid` 포함) 동시 지원, Win 11 24H2~26H2 공존(`forceguest=0`·`accounts /minpwlen:0`·`LimitBlankPasswordUse` 토글 `EmptyPasswordPolicyToggle`), 임시 공유 만료 타이머(TTL), `ABSHARE://` 연결 코드·QR 코드 발급 및 **`ActiveShare` 리스트 `'탐색기에서 열기'`(`\\IP\공유명` UNC 바로 열기)** 제공
  - **2-PC 1:1 상대 전용 격리(`single_peer`) & 사무실 팀원 N명 개별 격리(`multi_peer`)**: 보안 계정 모드에서 지정한 상대 PC 1명 또는 팀원 N명(`ABPeer_*` 고유 계정·강력 암호 자동 발급, 멤버별 `전체 권한`/`읽기 전용`·대상 PC 호스트명 지정)과 관리자(`S-1-5-32-544`)·`SYSTEM`만 허용하고 NTFS 상속(`icacls /inheritance:r`)과 `Everyone`·`Users`·`Authenticated Users`·`Guests`·`Anonymous` SMB/NTFS 접근을 전면 차단(시스템 루트 보호 가드·미사용 `ABPeer_*` 자동 정리·멤버별 개별 `ABSHARE://` 코드/QR 및 USB `.portable.json` 호스트명 자동 매칭 포함)
- **클라이언트 PC (원클릭·수동 네트워크 드라이브 연결)**:
  - `/24` 로컬 서브넷 SMB `445`·NetBIOS 자동 탐색(비차단 4초 타임아웃 `net view` 기반 계정/게스트 힌트 추정) 및 **23개 드라이브 문자(`Z:`~`D:`) 동시 다중 연결**·동일 호스트 다른 계정 세션 충돌(`Error 1219`) 인라인 사전 경고 지원
  - **스마트 SMB 인증 감지(`detectSmartShareAuth` · `probeSmbTarget` · `ShareAuthProbeBar`)**: 유효 IPv4 입력 시 자동 탐지(`useEffect`), 30초 TTL 캐시·중복 요청 병합·비매핑 Win32 `WNetAddConnection2` 프로브·유휴 `IPC$` 세션 제외·`1219` 충돌 세션 일괄 정리·자동 계정 모드 전환 및 1클릭 되돌리기 지원
  - USB 포터블 설정(`AhBiShare_OneClick.portable.json`) 자동 채우기(**호스트명 지정 1:1/팀원 격리 공유 우선 정렬 및 전용 자격증명 자동 매칭**), **탐색된 로컬 네트워크 공유 PC 행별 바탕화면 IP 바로가기(`.lnk`) 생성(`\\IP` 및 `\\IP\공유명`) · `IP 열기`(`\\IP` 탐색기 바로 열기)**, **네트워크 변경 자동 감지 및 끊긴 드라이브 복구(자동 재연결·대역 불일치 판별·암호 재입력 유도)**, **저장 자격증명(IP/호스트명 교차 매칭)·비밀번호 눈 아이콘 토글**, Windows `0x80070035`/`1272`/`5`/`58`/`86`/`1219`/`1385` 자동 진단 및 **6개 전 탭 통합 새로고침 버튼** 제공
- **사용장소별 개별 프로필 및 1클릭 일괄 적용 (`locations/*.location.json`)**:
  - 사무실·집·현장 등 장소별 호스트/클라이언트 구성을 **AES-256-GCM 암호화** 파일로 분리 저장(활성 보안 계정 클라이언트 모드/자격증명 보존) 및 JSON 내보내기/불러오기
  - **네트워크 대역(`subnetPrefix`) 변경 실시간 자동 감지**(`LocationProfileBar` 전환/사전 검증 배너 연동), **저장된 프로필 내용 직접 수정 에디터**(Windows SAM 계정 검증 포함) 및 **사전 검증(Pre-flight Check)** 모달을 통한 원클릭 일괄 적용 지원
- **OS 호환성 매트릭스 (Win 10 ~ Win 11 26H2)**:
  - 호스트–클라이언트 정책 불일치 실시간 감지·**항목별 색상 비교 배지**·**10대 핵심 보안 정책 원복 심층 감사 보고서**(`LmCompatibilityLevel < 3` 복원 포함)·**전문가 레지스트리 원시 값 좌우 비교 뷰**·**KB5065426 중복 Machine SID 우회(KIR `1517186191=0`)**·원클릭 일괄 자동 정렬 및 재부팅 판단 제공
  - **상단 1줄 핵심 상태 요약과 4개 목적별 하위 탭(`빠른 진단·패치`, `양단 비교·USB 예약`, `보안 감사·특수 진단`, `OS 변천 이력·전체표`)** 으로 배지·테두리를 줄이고 원클릭 해결·패치 중심으로 차분하게 탐색 가능
- **구형 OS 공유 및 양방향 브릿지 (Win 7 · 8 · 8.1 ⇄ Win 10 · 11)**:
  - 2단계 안내 흐름(`1단계 메인 PC` / `2단계 클라이언트 PC`), SMB 2.1/3.0 비암호화 호환 브릿지, 2단계 확인 기반 SMB 1.0 안전 제어(`mrxsmb10` 대칭 원복), `forceguest=0` 정밀 원복, `Error 58` 진단, Win 7 `HNetCfg.FwPolicy2` 프로필 판별, **`ActiveShare` `'탐색기에서 열기'`(UNC)**, **탐색된 공유 PC IP 바로가기(`.lnk`) 생성/`IP 열기`** 및 **실패 진단 복구 액션** 제공
  - 순정 Win 7 `cmd.exe` 호환 `.bat`(`upgradedHostGuestUnblock.bat` 및 `[char]34`·선초기화 복원·로케일 무관 방화벽) + UTF-16LE BOM `.reg` 4종 오프라인 USB 키트 생성 및 **Win 10/11 ⇄ Win 7/8 양방향 JSON 데이터 브릿지** 지원
- **자료 자동 백업 & 시점 복원 (`<appDir>/backup` · `BackupRestoreModal`) · 일일 로깅 (`<appDir>/log`)**:
  - 앱 실행 폴더 하위 `backup` 폴더에 `.portable.json`·`locations/*.location.json`·`troubleshootTickets` 전체를 기존 AES-256-GCM 암호화 상태로 자동/수동 백업하고 **최근 20개 스냅샷(`BACKUP_MAX_SNAPSHOTS = 20`) 회전 보관** 및 삭제·변경·초기화·복원 직전 자동 안전 백업(중복 해시 스킵) 생성
  - 상단 바·실행 이력 화면에서 전용 **백업·복원 모달**을 열어 검색·필터·수동 백업·원클릭 시점 복원·백업 폴더 열기를 수행하며, 실행 로그는 `<appDir>/log/AhBiShare_YYYY-MM-DD.log`(UTF-8 BOM·자격증명 마스킹)에 일일 기록
- **USB 양방향 오류 전달 & 3단계 해결 마법사 ↔ OS 매트릭스 실시간 동기화**:
  - 오류 티켓(`troubleshootTickets`, 평문 비밀번호·토큰 자동 마스킹)을 `.portable.json`에 통합 저장해 반대편 PC에서 상단 배너 및 3단계 해결 마법사를 자동 표시
  - **`SyncAwarePolicyBadge`(`Policy Matched`)** 로 로컬 OS 정책 상태를 실시간 대조해 이미 충족된 마법사 단계를 자동 완료·건너뛰기 처리하고, OS 호환성 매트릭스·호스트 패널·대기 작업(`pendingHostActions`)과 양방향 동기화
- **한국어/영어(`ko`/`en`) 다국어 지원 · MIT 라이선스 고지 모달 · GitHub 포터블 자가 교체**:
  - OS 로케일 자동 감지(`localeHelper.js`) 및 상단 `KO / EN` 즉시 전환 UI·IPC 백엔드 메시지 다국어 동기화 지원
  - 앱 내 오프라인 **라이선스 및 오픈소스 고지 모달(`LicenseNoticesModal`)**에서 MIT 전문 및 서드파티 고지 확인·복사·설치 폴더(`LICENSE`, `NOTICE`, `THIRD-PARTY-NOTICES.md`) 열기 지원
  - GitHub Releases(REST API + Atom/`expanded_assets` 폴백) 감지, 공식 도메인·PE(`MZ`) 헤더 검증, 취소 race-condition 차단, **비파괴 `wx` 쓰기 프로브(`exit 4` 가드) · AV 잠금 `loadPortableData` 보호** 및 기존 포터블 종료·제거 후 자동 교체·재실행
- **현장 기사 워크플로우 도구 (`v1.6.0`)**:
  - **다중 공유폴더·프린터 일괄 연결(`BatchFieldSetupModal`)**: 실시간 3단계 서브 파이프라인, **실행 취소(`#btn-batch-cancel` · `'cancelled'` 상태)**, **현재 큐 `.location.json` 프로필 저장(`#btn-batch-save-profile`)** 및 보조 섹션 점진적 공개(Collapsible) 지원
  - **공유 프린터 & Point and Print(`0x0000011b` / `0x00000709`) 원클릭 복구(`PrinterSharingModal`)**: `rpc_printer_compat` / `rpc_printer_default` 적용·원복, 오류 감지 자동 확장, 일괄 연결 실패 행 인라인 복구 및 작업 중 닫기/`ESC` 잠금 지원

---

## 🛠️ 실행, 빌드 및 Semantic Versioning 관리

```bash
npm install
npm run dev                  # 웹 개발 서버 (http://localhost:3000)
npm run lint                 # TypeScript 타입 검증 (tsc --noEmit)
npm run test:ui              # UI 워크플로우·Point and Print·정규식·CSS 안전성 회귀 검증
npm run build                # 프로덕션 웹 번들 빌드 (dist/, Chromium 106 호환)
npm run verify               # 29개 릴리즈·보안·백업·동기화·i18n·라이선스·IP 바로가기·NAS 조회·1:1/팀원 격리·현장 워크플로우·서브넷 동기화·심층 점검·Tauri Lite·SemVer 검증
npm run electron:build       # Windows 표준 포터블/설치형 EXE (AhBi_Share_OneClick_v1.6.0.exe)
npm run tauri:build:lite     # Tauri v2 WebView2 초경량 Lite 포터블 EXE (AhBi_Share_OneClick-Lite_v1.6.0.exe, ~6–8 MB)
npm run electron:build:lite  # (= tauri:build:lite 별칭) Windows Tauri Lite 포터블 EXE 빌드
npm run electron:build:win7  # Windows 7 SP1~8.1 전용 EXE (AhBi_Share_OneClick_Win7_v1.6.0.exe)
npm run electron:build:all   # 표준(Electron) + 경량(Tauri WebView2) 포터블 EXE 일괄 빌드 및 용량 비교
npm run version:bump -- patch --summary "변경 요약" --note "세부 기록"  # SemVer 버전 동기화 + 패치노트 자동 기록
```

Windows 환경에서 루트 `build.bat`을 실행하면 의존성 확인, `lint`/`verify` 검증, 표준(Electron)·Lite(Tauri WebView2)·Win 7(Electron 21) 포터블 EXE 및 표준/Lite Inno Setup 인스톨러(`AhBi_Share_OneClick-Setup_v1.6.0.exe` · `AhBi_Share_OneClick-Lite-Setup_v1.6.0.exe`)를 메타데이터 버전 번호와 함께 자동 빌드하고 `release\` 폴더를 엽니다.

### 경량 버전(`AhBi_Share_OneClick-Lite_v1.6.0.exe`) 초경량 Tauri WebView2 아키텍처
- **Electron/Chromium 동봉 제거**: Windows 10/11에 내장된 시스템 **Microsoft Edge WebView2 런타임**을 활용하고 Rust(`src-tauri/`) 네이티브 백엔드로 전환하여 단일 포터블 EXE 용량을 ~140 MB에서 **약 6–8 MB** 수준으로 획기적으로 축소했습니다. (Windows 7/8.1 구형 OS는 기존 `Win7` Electron 21 에디션 유지)
- **완전한 기능·암호화 호환성(100% IPC 패리티)**: `src/services/tauriBridgeShim.ts`가 33개 Tauri IPC 명령을 `window.ahbiShareElectron` 인터페이스로 투명하게 연결하며, `scrypt` + `AES-256-GCM` 저장소·`ABSHARE://` 토큰·`<appDir>/backup` 20개 회전·일일 로그·PowerShell 2.0/5.1 실행·LAN 탐색·GitHub 포터블 자가 교체까지 Standard 에디션과 동일하게 동작·데이터를 공유합니다.
- **Standalone / Setup 배포 호환**: 실행 시 UAC 관리자 권한(`requireAdministrator`)으로 시작되며, `scripts/upgradedHostGuestUnblock.bat`·법적 고지(`LICENSE`, `NOTICE`, `THIRD-PARTY-NOTICES.md`)가 바이너리에 내장되어 단독 EXE 복사만으로도 동작합니다.

---

## 📁 저장소 구조 (Core Tree)

```text
├── .github/workflows/release.yml   # Windows x64 5종 버전별 EXE (Rust+Node) 자동 빌드 및 Release 자산 정리
├── docs/                           # 공식 문서 허브, 패치노트, SemVer 규약, 릴리즈·블로거 원고
├── installer/setup.iss             # Inno Setup 다중 파일 설치 스크립트 (Lite WebView2 런타임 사전 확인 포함)
├── scripts/
│   ├── bump_version.js             # SemVer 3단계 버전 승격 + Tauri/Electron 설정·PATCH_NOTES.md 자동 동기화
│   ├── verify_portable_release.js  # 29개 독립 무결성·보안·백업·동기화·i18n·라이선스·1:1/팀원 격리·Tauri Lite·현장 워크플로우·서브넷 동기화·심층 점검 검증 스위트
│   ├── verify_ui_workflows.js      # UI 워크플로우 회귀 테스트 (일괄 취소·프로필 저장·0x0000011b·정규식·CSS 안전성)
│   ├── build_lite_exe.js           # Standard (Electron) / Lite (Tauri WebView2) 포터블 빌드 오케스트레이터
│   ├── build_win7_exe.js           # Windows 7 SP1~8.1 Electron 21 isolated build
│   └── upgradedHostGuestUnblock.bat# Win 11 24H2~26H2 공존 및 게스트/빈 암호 차단 해제 스크립트
├── src/                            # React 19 + TypeScript 프론트엔드, Tauri 브릿지 심(tauriBridgeShim.ts), i18n
├── src-tauri/                      # Lite 에디션용 Tauri v2 + Rust 네이티브 코어 (AES-256-GCM, PowerShell, 업데이터)
├── main.js                         # Standard / Win7 Electron 메인 프로세스, PowerShell 2.0/5.1 실행, IPC·업데이터
├── preload.js                      # Electron contextBridge IPC 보안 브릿지
├── localeHelper.js                 # OS 로케일 자동 감지 및 ko/en 문자열 선택 헬퍼
├── portableStore.js                # AES-256-GCM 포터블·장소·백업(20개 회전)·일일 로그 저장소
├── portableUpdater.js              # 에디션 판별, PE(MZ) 검증, GitHub 포터블 자가 교체 엔진
├── LICENSE / NOTICE / THIRD-PARTY-NOTICES.md  # AhBiYout MIT 라이선스 및 오픈소스 고지서
└── build.bat                       # Windows 원클릭 로컬 통합 빌드 스크립트
```

> 런타임 생성 데이터(`/backup/`, `/locations/`, `/log/`, `*.portable.json`, `*.location.json`, `*.backup.json`), 빌드 출력(`/dist/`, `/release*/`), 로컬 푸시 스크립트(`push_github*.bat`, `build_release.bat`)는 `.gitignore`로 Git 추적에서 엄격히 제외됩니다. 자세한 정책은 [`docs/github_release_guide.md`](docs/github_release_guide.md)를 참고하세요.

---

## 📚 공식 문서 모음 (`docs/`)

| 문서 | 설명 |
| :--- | :--- |
| [**`docs/README.md`**](docs/README.md) | 공식 문서 허브 및 버전·검증 명령 안내 |
| [**`docs/PATCH_NOTES.md`**](docs/PATCH_NOTES.md) | `최신 변경 내역` 및 `v1.0.0`~`v1.6.0` 전체 패치 노트 (CI 릴리즈 본문 원본) |
| [**`docs/VERSIONING.md`**](docs/VERSIONING.md) | Semantic Versioning(`MAJOR.MINOR.PATCH`) 3단계 관리 규약 |
| [**`docs/github_release_post.md`**](docs/github_release_post.md) | GitHub Releases 및 저장소 상세 소개 문서 |
| [**`docs/github_release_guide.md`**](docs/github_release_guide.md) | Core Tree `.gitignore` 추적 정책 및 GitHub Actions 릴리즈 운영 가이드 |
| [**`docs/google_blogger_post.md`**](docs/google_blogger_post.md) | Google Blogger `[작성 모드]` / `[HTML 편집 모드]` 원고 완본 |
| [**`docs/blogger_post.html`**](docs/blogger_post.html) | Google Blogger `[<> HTML 보기]` 직접 붙여넣기 전용 HTML 게시물 |

---

## 👨‍💻 제작자 및 공식 채널 안내
- **개발자 · 저작권**: **AhBiYout** (`Copyright © 2026 AhBiYout. All rights reserved.`)
- **소속회사**: [(주)청운정보시스템 (cisnet.co.kr)](https://www.cisnet.co.kr)
- **GitHub 저장소**: https://github.com/ahbiyout-all/AhBiShare-OneClick
- **공식 구글 블로그**: https://ahbiyoutvibe.blogspot.com/
- **라이선스 · 고지**: [MIT License](LICENSE) · [NOTICE](NOTICE) · [Third-Party Notices](THIRD-PARTY-NOTICES.md)
