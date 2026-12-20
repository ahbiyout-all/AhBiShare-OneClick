# 🚀 AhBi_Share_OneClick v1.6.0 — GitHub 릴리즈 & 저장소 소개 문서

[⬅️ 루트 `README.md`](../README.md) · [패치 노트 (`docs/PATCH_NOTES.md`)](PATCH_NOTES.md) · [문서 허브 (`docs/README.md`)](README.md) · [GitHub 운영 가이드 (`docs/github_release_guide.md`)](github_release_guide.md)

> **Windows 7 SP1 ~ Windows 11 26H2** 환경에서 클릭 한 번으로 공유폴더 개설, 네트워크 드라이브 연결, 사용장소별 프로필(`.location.json`) 일괄 적용, `<appDir>/backup` 암호화 자동 백업·시점 복원, 구형 OS(SMB) 호환 브릿지 구성을 지원하는 **독립형 오픈소스 유틸리티**입니다.

---

## 📦 배포 파일 안내 (`v1.6.0` · GitHub Releases)

| 파일명 | 권장 대상 | 특징 |
| :--- | :--- | :--- |
| **`AhBi_Share_OneClick_v1.6.0.exe`** | Windows 10 / 11 (x64) | 표준 단일 포터블 실행 파일 (Electron · 무설치 USB 휴대 실행) |
| **`AhBi_Share_OneClick-Lite_v1.6.0.exe`** | Windows 10 / 11 (x64, WebView2) | **Tauri v2 WebView2** 네이티브 초경량 포터블 (~6–8 MB 단일 EXE) |
| **`AhBi_Share_OneClick-Lite-Setup_v1.6.0.exe`** | Windows 10 / 11 (x64, WebView2) | **Tauri v2 WebView2** 경량 Inno Setup 설치형 (WebView2 사전 확인·방화벽 자동 등록) |
| **`AhBi_Share_OneClick_Win7_v1.6.0.exe`** | Windows 7 SP1 / 8 / 8.1 (x64) | 레거시 OS 전용 Electron 21 기반 호환 포터블 빌드 |
| **`AhBi_Share_OneClick-Setup_v1.6.0.exe`** | Windows 7 ~ 11 (x64) | 표준 Electron Inno Setup 설치형 (바로가기·바탕 화면·방화벽 자동 등록) |

👉 **최신 릴리즈 다운로드**: [GitHub Releases (`v1.6.0`)](https://github.com/ahbiyout-all/AhBiShare-OneClick/releases/latest)

---

## ✨ v1.6.0 주요 변경 내역 (최신 `v1.6.0` · Semantic Versioning: `MINOR`)

### 🟢 신규 기능 및 고도화 (`v1.2.0` ~ `v1.6.0`)
- **활성 서브넷 자동 동기화 통합 · PC/NAS/프린터 다중 필터 & 프린터 우선 정렬 · CI UI 테스트 연동 (`v1.6.0` · `MINOR`)**:
  - **공통 서브넷 유틸리티(`src/utils/networkSubnet.ts`) 통합 자동 동기화**: `App.tsx`·`ClientPanel`·`LegacySharingPanel`·`BatchFieldSetupModal`·`PrinterSharingModal`·`DiagnosticsModal`·`NetworkMatrixPanel`·`LocationProfileEditView` 전반의 하드코딩 `192.168.0.10` 기본값·플레이스홀더를 현재 PC 활성 서브넷으로 통합 자동 동기화하고, 끝자리 점(`.`) 미완성 IPv4 가드 및 수동 편집 보호(`userEditedTargetRef`·`legacyTargetEditedRef`)를 적용했습니다.
  - **탐색된 LAN 장비 PC/NAS/프린터 다중 선택 필터 (`PeerDeviceFilterBar`)**: `ClientPanel` 및 `LegacySharingPanel`에 컴퓨터·NAS·프린터(및 기타 장비 조건부 노출) 다중 선택 필터 바와 패널 간 실시간 동기화(`ahbishare:peer-filter-changed`)를 적용했습니다.
  - **원격 공유 프린터 연결 모달 프린터 우선 정렬 (`PrinterSharingModal`)**: `PeerDeviceFilterBar`(`idPrefix="printer"`)를 재사용해 프린터 유형 우선 정렬(`PRINTER_PEER_SORT_ORDER`), 컬러 배지, 최대 12개 장비 노출로 개선했습니다.
  - **CI·빌드 파이프라인 `npm run test:ui` 연동 & 29대 무결성 검증 (`Check 29`)**: GitHub Actions(`.github/workflows/release.yml`)와 `build.bat`에 `npm run test:ui`(8대 UI 워크플로우 검증)를 추가하고, 독립 검증 스위트를 **29대 무결성 검증(`Check 29`)**으로 확장했습니다.
- **현장 기사 워크플로우 고도화 — 일괄 연결 취소·프로필 저장, Point and Print `0x0000011b` 원클릭 복구, 점진적 공개 UI & UI 회귀 테스트 (`v1.5.0` · `MINOR`)**:
  - **다중 일괄 연결 실행 취소(`#btn-batch-cancel`) & `.location.json` 프로필 저장(`#btn-batch-save-profile`)**: 실행 중 현재 항목 완료 후 나머지 대기 항목을 안전하게 `'cancelled'` 상태로 중단하고 타임라인·상태 필터에서 구분 표시하며, 현재 공유폴더 큐를 새 `.location.json` 프로필로 즉시 저장(`handleSaveBatchQueueToProfile`)할 수 있습니다.
  - **Point and Print(`0x0000011b` / `0x00000709`) 원클릭 호환 패치 및 기본 보안 원복**: 기존 `buildOsCompatibilityPatchScript('rpc_printer_compat' | 'rpc_printer_default')`를 재사용해 오류 감지 시 `PrinterSharingModal` 복구 패널 자동 확장·강조 및 일괄 연결 실패 프린터 행 인라인 복구 버튼(`#btn-batch-rpc-fix-*`)과 작업 중 닫기/`Escape` 잠금(`rpcFixBusy`)을 제공합니다.
  - **점진적 공개(Collapsible) UI 정돈 & UI 워크플로우 회귀 테스트(`npm run test:ui`)**: 수동 UNC 입력·RPC 복구·포트 445 사전 점검·프린터 큐 보조 섹션을 기본 접힘 토글로 정돈하고, 별도 패키지 없는 `scripts/verify_ui_workflows.js` 및 무결성 검증 스위트(`Check 28`)를 추가했습니다.
- **다중 일괄 연결 인터랙티브 타임라인 · 수동 IP 검증 · LAN PC 전용 필터 · 역할별 프린터/일괄 탭 격리 · CI 발행 오류 수정 & 심층 감사 (`v1.4.0` · `MINOR`)**:
  - **다중 공유폴더·프린터 일괄 원클릭 연결(`BatchFieldSetupModal`) 고도화**: 공유폴더(`runClientOneClick`)와 공유 프린터(3단계 UNC/Spooler 사전 점검 · 연결 · 기본 지정) **실시간 서브 파이프라인**, 100ms 경과 타이머, 클릭형 구간 점프 스트립, 상태 필터 탭(`전체`/`성공`/`실패`/`대기` + 빈 필터 자동 폴백), 세부 단계 전체 펼치기/접기, 단일/일괄 재시도 자격증명 가드, 유효 행 중복 드라이브 문자 충돌 차단, UNC/공유명 슬래시 정규화 및 완료 드라이브 `열기` 버튼을 추가했습니다.
  - **수동 IP 공유PC 확인(`#client-manual-ip-box`) & LAN PC 전용 필터(`#chk-peer-pc-only`)**: TCP 445·공유목록 사전 확인 시 호스트 변경 잔류 상태(`probeResult`/`smartResult`/`autoSwitched`/`isolatedCodeNotice`)를 정리하고, HP JetDirect(`NPI`)·모델명(`HP-Mxxx`)·HP/ASUS/Galaxy Book 노트북이 프린터/NAS로 오분류되지 않도록 정규식을 정교화했습니다.
  - **역할별(`Host`/`Client`) 퀵바 & 프린터 모달 탭 격리(`PrinterSharingModal`)**: `share`/`connect`/`both` 단일 모드 전환, 진행 중 닫기/`ESC`/배경 클릭 잠금, 피어 변경 시 잔류 원격 프린터 초기화, 공유명 유효성 검증, `Enter` 키 제출 및 다크 모드 입력 대비를 보강했습니다.
  - **GitHub Actions CI `electron-builder` v26 암시적 발행 오류 수정**: `scripts/build_lite_exe.js`, `scripts/build_win7_exe.js`, `package.json`(`electron:build`), `.github/workflows/release.yml`에 `--publish never`를 명시하고 패키징 단계의 불필요한 `GH_TOKEN`을 제거해 기존 릴리즈 충돌 취소 오류를 해결했습니다.
- **Tauri v2 WebView2 Lite 전환 (~6–8 MB) · 한/영 다국어 · MIT 고지 모달 · 네트워크 감시 & 드라이브 복구 · OS 매트릭스 4탭 개편 · IP 바로가기 & 심층 점검 정비 (`v1.3.1` · `PATCH`)**:
  - **경량 Lite 에디션(`AhBi_Share_OneClick-Lite_v1.3.1.exe` · `AhBi_Share_OneClick-Lite-Setup_v1.3.1.exe`) Tauri v2 WebView2 전환**: Windows 10/11 내장 Edge WebView2 런타임과 Rust 네이티브 코어(`src-tauri/` · `tauriBridgeShim.ts`)로 전환하여 단일 포터블 실행 파일 용량을 ~6–8 MB로 경량화하면서도 Standard · Win 7 Electron 에디션과 동일한 AES-256-GCM 암호화 저장·`<appDir>/backup` 시점 백업·PowerShell 2.0 엔진·GitHub 포터블 자가 교체를 100% 호환 지원합니다.
  - 상단 바(`TopBar`) **한국어/영어(ko/en) 실시간 전환**, **AhBiYout** MIT 라이선스 및 `THIRD-PARTY-NOTICES.txt` 빌드 번들 자동 생성·앱 내 **라이선스 및 오픈소스 고지 모달(`LicenseNoticesModal`)**을 추가했습니다.
  - 현장 방문 점검용 USB 환경에 맞춰 **네트워크 변경 자동 감지(`watchNetworkChanges`) & 끊긴 네트워크 드라이브 원클릭 복구(`recoverDisconnectedDrive`)**를 통합하고, **OS 호환성 매트릭스를 상단 1줄 상태 요약과 4개 목적별 하위 탭(`빠른 진단·패치`, `양단 비교·USB 예약`, `보안 감사·특수 진단`, `OS 변천 이력·전체표`) 구조의 차분한 화면**으로 개편했습니다.
  - `"탐색된 로컬 네트워크 공유 PC"` 목록에서 **`IP 바로가기`**(`\\<IP>` 바탕 화면 `.lnk`), **`IP 열기`**(`\\<IP>` 탐색기), **`\\IP\<share> 바로가기`**를 바로 생성할 수 있으며, NAS·보호 PC 선택 시 존재하지 않는 기본 폴더명(`AhBiShared`/`WorkDocs`) 자동 채움을 제거하고 **`목록 조회`(`listRemoteShares` · Win32 `NetShareEnum`)** 및 **`Error 67` 진단 분리**, **Lite 설치형(`AhBi_Share_OneClick-Lite-Setup_v1.3.1.exe`)**을 추가했습니다. 또한 `portableStore.js` 호스트 정책 4필드(`forceGuest`·`minimumPasswordLength`·`machineSidPrefix`·`kirOverride1517186191`) 보존, `main.js` `scan-lan-peers` `parseLastJsonObject`·`open-backup-folder` 미생성 가드·장소 프로필 로케일 전파, `ClientPanel`/`LegacySharingPanel`/`App.tsx` `targetHostName` 정합성·PS 2.0 `NullString` 가드·설치기 표준↔Lite 교차 업그레이드 정리·매트릭스 전역 재부팅 배너/입력 보존 심층 점검 수정 및 **29대 무결성 검증 스위트**·문서 자동화를 반영했습니다.
- **2-PC 1:1 상대 전용 격리(`single_peer`) & 사무실 팀원 N명 개별 격리 공유(`multi_peer`) (`v1.3.1` · `PATCH`)**:
  - 보안 계정 모드에서 `표준 공유(standard)`, **2-PC 1:1 상대 전용 격리(`single_peer`)**, **사무실 팀원 N명 개별 격리(`multi_peer`)** 를 선택해 `ABPeer_*` SAM 호환 고유 계정·강력 암호를 자동 발급하고 멤버별 `전체 권한`/`읽기 전용` 및 `intendedClientHost`를 지정할 수 있습니다.
  - PowerShell 2.0 호환 `icacls /inheritance:r` + SID(`S-1-5-32-544` 관리자, `S-1-5-18` SYSTEM)로 상속 및 `Everyone`/`Users`/`Authenticated Users`/`Guests`/`Anonymous` 접근을 SMB·NTFS 양측에서 차단(시스템 루트 보호 가드 및 미사용 `ABPeer_*` 자동 정리 포함)하며, Node/Rust 양측 AES-256-GCM 저장·USB `.portable.json` 호스트명 우선 자동 매칭·**23개 드라이브(`Z:`~`D:`) 다중 연결**·**`Error 1219` 충돌 경고**를 지원합니다.
- **자료 자동 백업 및 시점 복원 시스템 (`<appDir>/backup` · `BackupRestoreModal`) (`v1.3.0`)**:
  - 앱 실행 폴더 하위 `backup` 폴더에 포터블 설정(`.portable.json`), 사용장소 프로필(`.location.json`), USB 오류 티켓(`troubleshootTickets`) 전체를 기존 AES-256-GCM 암호화 상태로 자동 및 수동 백업합니다.
  - 삭제·변경·초기화·복원 직전 자동 안전 백업(동일 해시 중복 스킵)을 생성하며, 최근 20개 스냅샷(`BACKUP_MAX_SNAPSHOTS = 20`) 회전 보관을 유지합니다.
  - 전용 **백업·복원 모달(`BackupRestoreModal`)**에서 백업 목록 조회, 필터/검색, 수동 백업 생성, 원클릭 시점 복원(복원 전 안전 백업 선행), 개별 삭제 및 백업 폴더 열기를 지원하며, 상단 바(`TopBar`) 및 실행 이력(`logs`) 단축 버튼과 연동됩니다.
- **OS 호환성 매트릭스 ↔ USB 해결 마법사 양방향 실시간 동기화 (`SyncAwarePolicyBadge`) (`v1.3.0`)**:
  - `TroubleshootWizardModal` 렌더링 시 로컬 `policyStatus`와 각 단계를 실시간 비교하여 이미 시스템 패치로 충족된 단계를 자동으로 완료·건너뛰기(`Policy Matched`) 처리하고, 매트릭스와 마법사 간 재부팅/대기 작업을 일관 동기화합니다.
- **10대 보안 원복 심층 감사 보고서 · 호스트 불일치 색상 배지 · 전문가 레지스트리 원시 값 비교 뷰 (`v1.2.1`)**:
  - 보안 원복 직후 SMB 서명·게스트 차단·NTLM·LSA 등 10개 핵심 항목의 기본값 복구 상태를 정밀 검증하는 **보안 원복 심층 감사 보고서(`SecurityRollbackReport`)** 와 대상 호스트 기대 정책과의 **항목별 색상 배지(`일치`·`주의`·`충돌`)** 를 제공합니다.
  - **전문가 비교 뷰(`ExpertComparisonView`)** 를 통해 로컬 PC와 대상 호스트의 10대 보안 정책 원시 레지스트리 경로·키·실측 값을 좌우 나란히 비교할 수 있습니다.
- **저장된 사용장소별 프로필(`.location.json`) 내용 직접 수정 에디터 (`v1.2.1`)**:
  - 저장된 사용장소 파일의 기본 정보·참고 네트워크 대역·선호 호환 모드·호스트 공유폴더(TTL/계정 암호)·클라이언트 드라이브·호스트 프리셋을 앱 내에서 직접 편집(`내용 수정`)하고 AES-256-GCM 재암호화 저장을 지원합니다.
- **사용장소 일괄 적용 사전 검증(Pre-flight Check) 단계 및 결과 모달 (`v1.2.1`)**:
  - 사용장소 1클릭 일괄 적용 직전 `LocationPreflightModal`을 통해 관리자 권한·SMB 서비스·참고 네트워크 대역, 호스트 공유폴더 경로 존재·NTFS ACL 권한·기존 공유 충돌·자격증명, 클라이언트 드라이브 문자 충돌·대상 호스트 TCP 445 포트 연결 가능 여부를 읽기 전용으로 사전 점검(`buildLocationPreflightScript` · `preflightLocationProfileBatch`)하고 `통과`·`주의`·`오류` 배지 및 `다시 검사`·`프로필 내용 수정`·`일괄 적용 실행` 액션을 제공합니다.
- **보안 계정 편의 UI(비밀번호 가시성 토글 · 5종 숫자 암호 프리셋) & 전 탭 통합 새로고침 (`v1.2.1`)**:
  - `ClientPanel` 및 `LegacySharingPanel` 클라이언트 암호 입력란에 비밀번호 가시성 토글(`Eye`/`EyeOff`)과 다중 출처 자격증명 자동 매칭(`resolveClientAccountCredentials` · `hostCandidates`)을 적용해 오타를 방지합니다.
  - `PresetPasswordGrid`를 통해 메인·클라이언트·구형 OS 보안 계정 폼 상단에 5종 사무실 표준 숫자 암호 프리셋(`AhBiShare/123456` ~ `Visitor/111111`)을 제공하며, 워크스페이스 전 6개 탭 상단에 통합 **새로고침 버튼(`handleRefreshTab`)**을 배치했습니다.
- **수동 NAS·공유폴더 스마트 SMB 인증 감지 (`detectSmartShareAuth` · `probeSmbTarget` · `ShareAuthProbeBar`) (`v1.2.1`)**:
  - 수동 IP/공유명 입력(`App.tsx` 유효 IPv4 자동 `probeSmbTarget` `useEffect` · `onBlur` · `650ms` 디바운스), LAN 탐색 선택(`authModeHint` 추론 포함), `인증 방식 확인` 버튼 및 연결 실행 전 가드를 통해 드라이브를 점유하지 않는 비매핑 Win32 `WNetAddConnection2` + `WNetCancelConnection2` 프로브를 수행하며 **30초 TTL 캐시 및 중복 프로브 병합**으로 반응 속도를 높였습니다.
  - 대상 NAS 또는 공유폴더가 **무비밀번호 허용**인지 **보안 계정 필수(Error 86/1223/1326/5)**, **로컬 게스트 차단(1272)**, **호스트 게스트 거부(1385)**, **공유폴더 없음(67)**, **기존 세션 활성(1219)**인지를 연결 전 고지하며, **`탐지 시 자동 전환`** 옵션 활성 시 즉시 보안 계정 모드 전환·다중 출처 저장 자격증명 자동 채움·토스트 안내 및 **`무비밀번호로 유지`** 되돌리기, `1219` 세션 일괄 정리 복구를 지원합니다.
- **`ActiveShare` 리스트 `'탐색기에서 열기'`(UNC 바로 열기) & USB 쓰기 안전성 강화 (`v1.2.1`)**:
  - 메인 PC 공유 개설 및 구형 OS 1단계 활성 공유 목록(`ActiveShare`)에 **`탐색기에서 열기`** 버튼을 추가해 `resolveActiveShareUncPath`(`\\IP\공유명`) 경로를 Windows 탐색기(`explorer.exe`)로 즉시 열 수 있습니다.
  - USB 휴대 실행 시 쓰기 금지 요소(`StorageDevicePolicies`, `diskpart readonly`, `attrib +R`, `IsReadOnly=$true`, `autorun.inf` 등)를 일절 주입하지 않으며, 비파괴 0바이트 `wx` 배타 프로브(`probeDirectoryWriteSafety`)·`EROFS`/`EPERM`/`ENOSPC` 오류 분류·레거시 USB 키트 `atomicWriteBuffer` 원자적 기록 및 포터블 업데이트 전 `exit 4` 쓰기 보호 가드로 USB 데이터 무결성을 보호합니다.
- **USB 양방향 오류 전달 & 3단계 단계별 해결 마법사 (`troubleshootTickets` · `TroubleshootHandoffBanner` · `TroubleshootWizardModal`) (`v1.2.1`)**:
  - 메인 PC·클라이언트 PC·구형 OS 실행 중 발생한 연결/개설 오류 티켓을 별도 파일 없이 기존 **`AhBiShare_OneClick.portable.json` 내부(`troubleshootTickets`)에 통합 저장**하며, `stripSensitiveCredentialText`로 `ABSHARE://` 토큰 및 `/pass:` 평문 비밀번호를 자동 마스킹합니다.
  - USB를 반대편 PC에 연결해 실행·새로고침하면 `evaluateTroubleshootTicketsForPc`가 대상 PC와 일치하는 미해결 티켓(`open` / `host_fixed` / `client_fixed`)을 감지해 **상단 배너 표시 및 3단계 해결 마법사(`01. 원인 및 양단 현황` · `02. 단계별 해결 실행` · `03. 검증 및 전달 · 완료`)를 자동 오픈**합니다. `Error 1385`·`1223`·`0x80070035/1272`·`5/86/1326`·`58`·`53`·`1219`·`85` 및 호스트 개설 실패에 대한 양측 원클릭 복구(`지금 적용`·`건너뛰기`·`명령 복사`·`445 도달성 점검`)를 지원하고, 완료 후 사용자가 직접 정리할 때까지 이력을 보존합니다.

- **실시간 작업 진행 모션창 (`WorkProgressModal`) — 주요 작업 11종 전면 적용 (`v1.2.0`)**:
  - 공유 개설·해제, 네트워크 드라이브 연결·해제, OS 정책 변경·자동 정렬, 구형 OS(Win 7/8) 통합 개설·접속, 사용장소 일괄 적용, 호스트·클라이언트·만료 보안 원복까지 모든 주요 작업 시 **듀얼 링 SVG 회전 모션 + 실시간 단계 진행 타임라인 + 경과 시간 표시창**을 제공합니다.
  - 실행 중에는 닫기·ESC·배경 클릭·키보드(`Enter`/`Space`/`Tab`) 재실행을 차단하는 중앙 잠금 및 본문 스크롤 잠금을 적용하며, 작업 성공 시 **1.5초 카운트다운 자동 닫힘**, 오류 발생 시 원인 안내와 함께 수동 확인 시까지 창을 유지합니다.
- **사용장소별 개별 프로필(`.location.json`) & 1클릭 일괄 적용**:
  - 사무실·집·현장 등 사용장소별 호스트 공유 및 클라이언트 드라이브 타깃을 개별 AES-256-GCM 암호화 파일(`locations/*.location.json`)로 저장하고 목록 전환·JSON 내보내기/불러오기·**원클릭 일괄 적용**을 지원합니다.
- **GitHub 자동 업데이트 감지 + 기존 포터블 종료·제거·자동 교체(Self-Replace)**:
  - GitHub Releases(API + Atom/`expanded_assets` 이중 폴백)에서 최신 버전을 감지해 업데이트 확인창으로 안내합니다.
  - 실행 중인 포터블 에디션(`Standard` / `Lite` / `Win7`)을 파일명(`basename`)과 앱 식별자로 정확히 판별해 동일 에디션의 최신 `.exe`를 내려받고, 공식 GitHub URL 허용 목록 및 Windows PE 실행 헤더(`MZ`) 무결성 검증을 거친 뒤 **기존 포터블 프로세스를 종료·삭제하고 새 파일로 교체·재실행**합니다.
  - 기존 공유 데이터(`.portable.json`) 및 사용장소 프로필(`locations/`)은 안전하게 보존됩니다.

### 🔧 24H2/25H2 공유 오류 해결 & 심층 점검(Deep Audit) (`v1.1.1` ~ `v1.2.1`)
- **17차 자아성찰 심층 점검 — 스마트 인증 정책 엄격 정렬 · 배너 유지 · USB `loadPortableData` AV 잠금 보호 (`v1.2.1`)**:
  - `App.tsx` · `shareBridge.ts` · `ClientPanel.tsx` · `LegacySharingPanel.tsx`: `evaluateSmartAuthDecision` 억제 상태를 전 패널·`App.tsx`에서 공통 동기화(`isSmartAuthSuppressed`/`setSmartAuthSuppressed`)하고 `probeSmbTarget`의 정책 우회를 제거했으며, `pendingClientAuthMode` 수신 시 `ClientPanel` 650ms 디바운스 재탐지로 자동 전환 배너·`Undo` 버튼이 사라지지 않도록 `probeTimerRef` 취소·`completedProbeRef`/`smartResult`/`autoSwitchedFrom` 동기화를 반영하고, 호스트/공유명 수동 수정 시 잔류 `ABSHARE://` 연결 코드 토큰을 정리했습니다.
  - `portableStore.js` · `main.js`: `readUtf8WithRetrySync` 및 읽기 오류 vs JSON 손상 분리 처리를 통해 일시적 AV 파일 잠금(`EBUSY`/`EACCES`) 또는 읽기 전용(`writeProtected`) USB 환경에서 정상 `AhBiShare_OneClick.portable.json`이 `.corrupt-*.json`으로 오인 변경되지 않도록 수정하고, `save-legacy-scripts` 중복 프로브 정리 및 `export-location-profile-file` `writeProtected` 오류 전파를 반영했습니다.
- **구형 OS(Win 7·8·8.1 ⇄ Win 10·11) 공유 전수 검증 및 개선 (15차 심층 점검 · `v1.2.1`)**:
  - `LegacySharingPanel.tsx`: `modern_to_legacy` ↔ `legacy_to_modern` 토폴로지 방향 판별 역전을 바로잡아 호스트/클라이언트 차단 진단이 정확한 방향에서 동작하도록 수정하고, 호스트 측 TCP 445 방화벽(`firewall445Allowed === false`) 및 Guest 네트워크 로그온 거부(`guestNetworkLogonDenied`) 진단을 추가했습니다.
  - `legacyScriptEngine.ts` (USB 오프라인 키트): PowerShell `-Command "..."` 내부 `\"` 따옴표 파싱 깨짐을 `[char]34`로 교정하고 한글 `게스트$` 정책 토큰을 인식하도록 보강했으며, `Rollback.bat` 복원 순서를 **표준 보안값 선초기화 → 사전 백업(`LanmanWorkstationPolicy.reg` 포함) 덮어쓰기**로 고쳐 신규 생성된 완화 키가 잔류하지 않게 개선하고, `forceguest=0`·로케일 무관 방화벽 그룹(`@FirewallAPI.dll,-28502`/`-32752`)·`profile=any`·`Public→Private`·`DISM /all`을 적용했습니다.
  - `powershellEngine.ts` · `networkEvolution.ts` · `shareBridge.ts` · `App.tsx`: `host`·`legacy_bridge_rollback`·`strict_26h2_default` 원복에 `forceguest=0` 초기화를 추가하고, Win 7 `HNetCfg.FwPolicy2` 활성 프로필 판별·`AhBiShare-Legacy-SMB-445`/`파일 및 프린터 공유(SMB-In)` 인식·`mrxsmb10 start= demand` 대칭 원복·`net user` 상세 오류 캡처를 구현했으며, SMB 전송 암호화·방언 불일치 **`Error 58`** 진단 분류, Win 7/8.1 `osDisplayVersion`(`SP1`/`8.0`/`8.1`) 보정 및 구형 OS **보안 계정 모드** 연결 시 불필요한 로컬 `Guest(*-501)` 개방 대신 `ensureLegacyRollbackSnapshot`만 확보하도록 개선했습니다.
- **16차 자아성찰 심층 점검 — 수동 NAS 사전 프로브 `IPC$` 오탐·`onBlur/onSubmit` 경합·Win32 우선순위·LAN 스캔 타임아웃 개선 (`v1.2.1`)**:
  - `powershellEngine.ts` (`buildShareAuthProbeScript`): LAN 탐색이나 탐색기 잔류 유휴 `IPC$` 연결을 활성 세션 충돌(`1219`)로 오인하지 않도록 필터링하고, 명시적 계정 거부(`86/1326/2202`) > Win11 게스트 차단(`1272/384`) > 일반 거부(`5/1223`) 순으로 Win32 판정 우선순위를 교정했습니다.
  - `main.js` (`scan-lan-peers`): `net.exe view`에 `ProcessStartInfo`(`StandardInput.Close()` + 4초 `WaitForExit`)를 적용해 자격증명 프롬프트/무응답 지연으로 인한 스캔 정지를 방지했습니다.
  - `ClientPanel.tsx` · `LegacySharingPanel.tsx`: `onBlur` 프로브 진행 중 `[원클릭 연결]` 제출 시 진행 중 프로브 Promise(`inFlightProbeRef`)를 대기하지 않고 Guest 연결이 출발하던 경쟁 조건을 해결하고, 탭 전환 시 프로브 취소·패널 간 `탐지 시 자동 전환` 옵션 동기화·프로필/코드 적재 시 배너 정리를 반영했습니다.
- **7~14차 자아성찰 심층 점검 — 모달 타이머·구형 OS 실패 복구·Enter 중복 제출·Atom URL & NTLM 복원 안정화 (`v1.2.1`)**:
  - `WorkProgressModal` · `LocationPreflightModal` `onCloseRef` 안정화로 1.5초 자동 닫힘/전역 키보드 리스너 재등록을 차단하고, `LegacySharingPanel` `2단계 클라이언트` 실패 배너에 `통합 해결 가이드`·`보안 계정 전환`(`switchToAccountMode`)·`호스트 복구 명령 복사` 및 비표준 드라이브 선택(`driveLetterOptions`)을 보강했으며, `HostPanel`/`ClientPanel`/`LegacySharingPanel` `Enter` 키 중복 제출 가드와 `main.js` Atom 태그 `decodeURIComponent` 예외 방어를 추가했습니다.
  - `LocationProfileEditView` · `LocationManagerModal` 내 `validateAccountUsername` SAM 계정 검증 및 `loadingEditId`/`isBatchApplying` 모달 잠금 가드 정렬, `shareBridge.ts` 내 활성 `account` 클라이언트 스냅샷 `resolvedAuthMode` 보존·웹 프리뷰 `decodeConnectionCode`/`LOCATION` 자격증명 복원·`pingHost(host, [], netInfo)` 서브넷 전달, `main.js` 포터블 업데이터 `downloadState.cancelled` 취소 경쟁 조건(cancel race) 차단, `strict_26h2_default` `LmCompatibilityLevel < 3` 실제 복원 및 `SecurityRollbackReport` 미복구 버튼 무한 루프 방지(`recommendedModes` 기반 판정)를 반영했습니다.
  - Windows 보안 계정 모드에서 자동 비활성화되는 내장 `*-501` `Guest` 계정과의 프리셋 충돌을 제거(`Visitor / 111111` 교체 및 `validateAccountUsername` 사전 차단)하고, 실패 배너의 `보안 계정 모드로 즉시 전환`(`switchToAccountMode`)·LAN 피어 기반 `hostCandidates` 교차 매칭·전 탭 새로고침 동시성 가드(`isRefreshing` / `refreshTabInFlightRef`)·활성 사용장소 프로필 재동기화를 반영했습니다.
  - IPv4 주소 점(`.5`, `.86` 등) 에러코드 오분류 차단, HTTPS 리다이렉트 `settled` · 업데이터 `mkdtempSync` 가드, 전체 보안 원복(`handleFullSecurityRollback` · `RollbackPanel`) 실제 판정 배너 전파, `legacy_bridge_rollback` `*-501` Guest 비활성화 및 웹 프리뷰 시뮬레이션 정책 대칭 정렬을 반영했습니다.
  - `LocationProfileEditView` 내 11종 정책 모드·공유명/경로/호스트/`hostPreset` 암호 검증·행 삭제 가시성·`guest` 초기화 및 `LocationManagerModal` `Escape` 가드를 보완하고, `portableStore.js` 및 `shareBridge.ts` 내 `username` 우선 보존·웹 프리뷰 프로필 AES-GCM 암호화 저장/복호화·Electron 저장 후 캐시 재보관·프로필 전환 시 `prev.password` 누출 차단·실측 누락 스냅샷(`<미측정>`) 처리·하이픈(`-`) 호스트 차단·`openExternalReleaseUrl` HTTPS 검증을 적용했습니다.
- **6차 자아성찰 심층 점검 — 진행 모션창 포커스·모션 접근성 & 만료 원복·장소 일괄 적용 오류 수정 (`v1.2.0`)**:
  - `WorkProgressModal.tsx` · `index.css`: 실행 중 배경 버튼 키보드 재호출(`Enter`/`Space`/`Tab`) 차단 포커스 트랩·이전 포커스 복원·본문 스크롤 잠금을 구현하고, `prefers-reduced-motion: reduce` 환경에 `animation-iteration-count: 1 !important`를 추가해 무한 회전 깜빡임(Strobing)을 제거했습니다.
  - `App.tsx` (`handleExpirySecurityRollback` · `handleApplyOsPatch`): 만료 공유 보안 원복 시 `rollbackPolicies`·`strict_26h2_default` 양측 성공 여부를 검증해 실패 시 만료 알림 유지·오류 단계 추적(`failProgressJob`)을 적용하고, 정책 적용 실패 토스트가 완료 문구를 표시하던 버그를 수정했습니다.
  - `shareBridge.ts` (`applyLocationProfileBatch`): 누락된 공유 항목을 건너뛸 때 진행률 인덱스(`호스트 공유폴더(i/N)`)가 `App.tsx` `validShares` 목록과 어긋나던 인덱스 불일치 버그를 수정했습니다.
- **5차 자아성찰 심층 점검 — 보안 정책 따옴표 보존 · Null 세션 · Live 상태 동기화 정확도 개선 (`v1.1.5`)**:
  - `powershellEngine.ts` · `legacyScriptEngine.ts`: `secedit` UTF-16LE INF 파일 읽기 시 `[System.Text.Encoding]::Unicode`를 명시적으로 지정하고, `SeDenyNetworkLogonRight`에서 비게스트(공백 포함 그룹 등) 항목의 기존 따옴표(`$rawTok`/`$rawTk`)가 손실되지 않도록 보존했습니다.
  - `powershellEngine.ts` (`c_mount`): 보안 계정 모드에서 `/` 또는 `*`로 시작하는 암호가 `net.exe` CLI 옵션/프롬프트와 충돌하지 않도록 Win32 `WNetAddConnection2` 경로로 직행하게 수정하고, Guest 모드에 명시적 Win32 SMB **Null 세션**(빈 계정/빈 암호 `Invoke-WNetMap '' ''`) 폴백을 추가했습니다.
  - `shareBridge.ts` (`syncLiveState`): 외부에서 공유 로컬 경로(`folderPath`)가 변경되었거나 드라이브 문자가 다른 UNC 경로로 재매핑된 경우 기존 저장 메타데이터를 재사용하지 않고 최신 Live 상태로 정확히 갱신합니다.
- **4차 심층 점검 — 무비밀번호(Guest) 마운트 오류 86·1223 근본 해결 (`v1.1.4`)**:
  - `powershellEngine.ts` (`c_mount`): PowerShell 배열 인자 `'""'` 전달 시 네이티브 `net.exe`에 리터럴 문자열 `""`가 암호로 전달되어 `Guest`/`Anonymous` 모두 **시스템 오류 86(지정된 네트워크 암호가 맞지 않습니다)**을 일으키던 결함을 Win32 `WNetAddConnection2`(`mpr.dll`) 및 `ProcessStartInfo` 원시 `Arguments`(`""`, `Guest`/`Host\Guest`/`Anonymous` 우선) 호출로 근본 해결했습니다.
  - `powershellEngine.ts` (`h_auth` / `h_share` / `safe_compat` / `legacy_bridge_compat`): 호스트 `*-501` `Guest` 계정 빈 암호(`/passwordreq:no`) 명시 초기화·`S-1-5-7`(`ANONYMOUS LOGON`) 공유 권한 추가, 안전/구형 호환 패치 내 `LimitBlankPasswordUse=0`·LSA 익명 정책 정렬 및 `secedit` UTF-16LE INF 읽기(`[System.IO.File]::ReadAllLines`)를 보강했습니다.
  - `legacyScriptEngine.ts` · `networkEvolution.ts`: 오프라인 USB `.bat`/`.reg` 키트에도 `LimitBlankPasswordUse=0/1` 대칭 및 `ReadAllLines($inf)`를 적용하고, 시스템 오류 86(빈 암호 제한/Guest 암호 불일치) 실패 진단 가이드를 보강했습니다.
- **3차 자아성찰 심층 점검 안정화 (`v1.1.3`)**:
  - `portableUpdater.js`: 포터블 자동 교체 전 기존 EXE를 스테이징 백업(`old_portable_backup.exe`)하고, 대상 경로 복사 직후 PowerShell 2.0 호환 PE(`MZ`) 헤더 검증(`Test-ValidPeExe`) 및 실패 시 자동 백업 복원 롤백을 추가했습니다.
  - `main.js` · `bump_version.js`: 업데이터 PowerShell `spawn` PID 미생성/오류(`updaterProc.once('error')`) 시 `exitTimer`를 취소하고 에러를 안내하여 앱 무응답 강제 종료를 방지했으며, `APP_PKG_VERSION` 폴백 버전도 SemVer 스크립트로 자동 동기화합니다.
  - `portableStore.js`: USB 간 수동 복사·이름 변경으로 파일명과 내부 `profileId`가 달라진 `.location.json` 프로필도 조회·삭제할 수 있도록 `findLocationFileByProfileId` 폴백 탐색을 구현했습니다.
  - `shareBridge.ts` · `types/share.ts`: 클라이언트 마운트 시 `MountedDrive.username`과 비밀번호 런타임 캐시(`setCachedPassword`)를 함께 보존하고, Electron 사용장소 로드·가져오기 직후 `cacheLocationProfileCredentials`로 호스트·타깃 자격증명을 일괄 복원합니다.
- **Win 11 25H2 ↔ 24H2 시스템 오류 1385·1223 및 콘솔 한자 깨짐 수정 (`v1.1.1`)**:
  - 로컬 보안 정책 `SeDenyNetworkLogonRight`의 Guest/Guests(`*S-1-5-32-546`, `*-501`) 네트워크 로그온 차단을 `secedit`로 자동 해제하고, 클라이언트 `net.exe` stdin 격리 및 `decodeWindowsBuffer` UTF-16LE 오판(UTF-8 내 NULL 바이트)을 수정했습니다.
- **2차 자아성찰 심층 점검 안정화 (`v1.1.2`)**:
  - `fetchTextHttps` URL·HTTPS 프로토콜·리다이렉트 루프 검증 및 포터블 교체 이중 호출 가드(`isPortableReplacementQueued`)를 추가했습니다.
  - 사용장소 일괄 적용 시 `ABSHARE://` 코드·런타임 캐시에서 암호를 복원하고 계정 모드 암호 누락 시 무음 기본값 대체를 차단했습니다.
  - 오프라인 USB `.bat` 키트에 `UserRights.inf` 백업/복원 및 `SeDenyNetworkLogonRight` 해제를 반영하고, 구형 OS·장소 일괄 적용 직후 OS 정책 재동기화 및 업데이트 진행창 KB/미상 용량 표시·모달 입력 유지·호스트 공유명 커스텀 플래그 오류를 수정했습니다.
- **Windows 7 화면 및 PowerShell 2.0 호환성 (`v1.1.0`)**:
  - Tailwind CSS v4 `oklch()` 색상을 `chrome106`/`chrome100` 타깃으로 컴파일 변환해 Win 7(Electron 21) 검은 화면 문제를 해결하고, PowerShell 2.0 `$PSDefaultParameterValues`·`[Console]` 핸들 예외·`$null` NetBT 루프를 가드했습니다.
- **GitHub 저장소 Core Tree 정비 & 무결성 검증 체계**:
  - `.gitignore` 전면 개편을 통해 로컬 전용 스크립트(`push_github*.bat`, `build_release.bat`), 플랫폼 메타/첨부 이미지(`.aistudio/`, `metadata.json`, `/public/assets/aistudio/`), 업데이터 임시 파일(`_ahbishare_update/`, `*.part`, `*apply_portable_update.ps1`), 런타임 프로필·생성 키트(`*.portable.json`, `*.location.json`, `locations/`, `AhBiShare_*.bat`/`.reg`)를 업로드 대상에서 엄격히 분리했습니다.
  - CI 및 로컬 빌드 전 `npm run lint` (`tsc --noEmit`), `npm run test:ui` (`scripts/verify_ui_workflows.js`) 및 `npm run verify` (초기 11대 → 현행 29대 포터블·암호화·백업·양방향 동기화·i18n·라이선스·1:1/팀원 격리·Tauri WebView2 Lite·네트워크 복구·IP 바로가기·NAS 조회·현장 워크플로우·서브넷 동기화·심층 점검·업데이터·SemVer 무결성 스위트) 통과를 의무화했습니다.

---

## 🔒 보안 및 무결성 아키텍처
- **AES-256-GCM 암호화 & `<appDir>/backup` 자동·수동 시점 백업**: 포터블 저장소(`.portable.json`), 장소 프로필(`.location.json`), 백업 스냅샷(`backup/*.backup.json`)의 계정 자격증명은 디스크에 평문 저장되지 않습니다. 삭제·변경·초기화·복원 직전 자동 안전 백업(`auto_before_*`)과 최근 20개 회전 보관(`BACKUP_MAX_SNAPSHOTS = 20`), `resolveSafeBackupFilePath` 경로 이탈 차단을 적용합니다.
- **`<appDir>/log` 일일 UTF-8 BOM 로깅 & 자격증명 자동 마스킹**: 실행 이력을 앱 실행 폴더 하위 `log/`에 기록하며 `password=`, `cmdkey /pass:`, `ABSHARE://` 토큰 평문을 저장 전 자동 제거합니다.
- **업데이트 다운로드 검증**: `github.com/ahbiyout-all/AhBiShare-OneClick` 및 GitHub CDN(`*.githubusercontent.com`) HTTPS 주소만 허용하며 PE 헤더(`MZ`)와 다운로드 바이트 무결성을 사전 검증합니다.
- **관리자 권한 및 스냅샷 원복**: Windows 방화벽·SMB 레지스트리 정책 변경 전 사전 스냅샷(`Backup_Before_Apply`)을 보관하여 안전한 원복을 지원합니다.

---

## 🛠️ 로컬 빌드 · GitHub 선별 추적 · 문서/버전 관리
```bash
npm install
npm run lint                 # TypeScript 정적 타입 검증
npm run test:ui              # UI 워크플로우 및 Point and Print·정규식·CSS 안전성 회귀 검증
npm run verify               # 29개 독립 무결성·보안·백업·양방향 동기화·i18n·라이선스·1:1/팀원 격리·Tauri Lite·IP 바로가기·NAS 조회·현장 워크플로우·서브넷 동기화·심층 점검·업데이터·SemVer 검증 스위트
npm run build                # Windows 7 Chromium 106 호환 프로덕션 번들 (dist/)
npm run version:bump -- patch --summary "패치 요약" --note "세부 기록"
```
- Windows 환경에서는 루트 `build.bat`으로 표준(Electron)·Lite(Tauri WebView2)·Lite Setup·Win7·Setup 5종 버전별 EXE를 일괄 빌드합니다.
- GitHub 저장소에는 핵심 소스코드·공식 문서(`docs/README.md`, `docs/PATCH_NOTES.md`, `docs/VERSIONING.md`, `docs/github_release_post.md`, `docs/github_release_guide.md`, `docs/google_blogger_post.md`, `docs/blogger_post.html`)·빌드 설정만 선별 추적하며, 로컬 푸시 스크립트(`push_github*.bat`) 및 런타임 사용자 데이터(`/backup/`, `/locations/`, `/log/`, `*.portable.json`, `*.location.json`, `*.backup.json`)는 `.gitignore`로 엄격히 제외됩니다.
- 상세 추적 규칙 및 CI 배포 절차는 [`docs/github_release_guide.md`](github_release_guide.md), 전체 버전 관리 원칙은 [`docs/VERSIONING.md`](VERSIONING.md)를 참고하세요.

---

## 📜 릴리즈 이력 요약
- **`v1.6.0` (2026-12-20 · `MINOR`)**: **공통 서브넷 유틸리티(`src/utils/networkSubnet.ts`) 기반 전 패널/모달 활성 서브넷 자동 동기화**, **탐색된 LAN 장비 PC/NAS/프린터 다중 선택 필터 바(`PeerDeviceFilterBar`) 및 패널 간 실시간 동기화**, **`PrinterSharingModal` 프린터 우선 정렬·컬러 배지·최대 12개 노출**, **GitHub Actions CI·`build.bat` `npm run test:ui` 연동 및 29대 무결성 검증 스위트(`Check 29`) 확장**
- **`v1.5.0` (2026-12-19 · `MINOR`)**: **다중 일괄 연결 실행 취소(`#btn-batch-cancel`) & `.location.json` 프로필 저장(`#btn-batch-save-profile`)**, **Point and Print(`0x0000011b` / `0x00000709`) 원클릭 호환 패치 및 기본 보안 원복(오류 자동 확장·인라인 복구·닫기 잠금)**, **점진적 공개(Collapsible) UI 정돈**, **별도 패키지 없는 `npm run test:ui` 회귀 테스트 및 무결성 검증 스위트(`Check 28`) 추가**
- **`v1.4.0` (2026-12-19 · `MINOR`)**: **다중 공유폴더·프린터 일괄 원클릭 연결 인터랙티브 타임라인(공유폴더·프린터 3단계 서브 파이프라인 · 100ms 경과 타이머 · 클릭형 구간 점프 스트립 · 상태 필터 탭/폴백 · 전체 펼치기/접기 · 단일/일괄 재시도 자격증명 가드 · 중복 드라이브 차단 · UNC 정규화 · 드라이브 열기)**, **수동 IP 공유PC 사전 확인 & 잔류 상태 초기화**, **LAN PC 전용 필터(`NPI`/`HP-Mxxx`/노트북 정규식 정교화)**, **역할별(`Host`/`Client`) 퀵바 & 프린터 모달 탭 격리(진행 중 닫기 잠금 · 잔류 목록 초기화 · 공유명 검증)**, **GitHub Actions CI `electron-builder` v26 `--publish never` 암시적 발행 실패 수정**
- **`v1.3.1` (2026-12-01 · `PATCH`)**: **2-PC 1:1 상호 전용 격리(`single_peer`) & 사무실 팀원 N명 개별 격리 공유(`multi_peer` · `D:`~`Z:` 다중 드라이브 · `Error 1219` 경고)**, **Lite 에디션 Tauri v2 WebView2(~6–8 MB 단일 EXE & Setup) 전환**, 한국어/영어(`ko`/`en`) 실시간 전환·MIT 라이선스/서드파티 고지 모달(`LicenseNoticesModal`) 및 `THIRD-PARTY-NOTICES.txt` 자동 생성, 네트워크 변경 자동 감지 & 끊긴 드라이브 복구, OS 호환성 매트릭스 1줄 요약 + 4탭 차분한 UI 개편, 탐색된 LAN 공유 PC IP 바로가기(`.lnk`) 생성 & `\\IP` 탐색기 열기, NAS 자격증명 원격 공유폴더 목록 조회 & `Error 67` 분리, `portableStore`/`store.rs`/`connectionCode`/`powershellEngine`/`shareBridge`/구형 OS USB 매칭·교차 자격증명 차단 심층 감사(Deep Audit) 수정, 문서/블로거 HTML 자동화 및 29대 무결성 스위트 정비
- **`v1.3.0` (2026-11-25 · `MINOR`)**: 앱 실행 폴더 하위 `backup` 폴더 자동 생성 및 포터블 설정·사용장소 프로필·USB 오류 티켓 AES-256-GCM 암호화 자동/수동 백업, 삭제·변경·초기화·복원 직전 안전 백업 및 최근 20개 회전 보관, 전용 `BackupRestoreModal`·상단 바/실행 이력 단축 버튼 및 OS 호환성 매트릭스 ↔ USB 해결 마법사 양방향 실시간 동기화(`SyncAwarePolicyBadge`) 추가
- **`v1.2.1` (2026-11-22 · `PATCH`)**: 10대 보안 원복 심층 감사 보고서·호스트 불일치 색상 배지·전문가 레지스트리 원시 값 비교 뷰(`ExpertComparisonView`)·저장된 `.location.json` 프로필 내용 직접 수정 에디터·사용장소 일괄 적용 사전 검증(`LocationPreflightModal`)·클라이언트 비밀번호 가시성 토글·5종 숫자 암호 프리셋(`PresetPasswordGrid`)·전 탭 통합 새로고침 버튼·**수동 NAS/공유폴더 스마트 SMB 인증 감지(`detectSmartShareAuth` · `probeSmbTarget` · IPv4 자동 탐지 `useEffect`)**·**`ActiveShare` `'탐색기에서 열기'`(UNC)**·**USB 쓰기 안전성 강화**·**USB 양방향 오류 전달(`.portable.json` 통합 `troubleshootTickets`) & 3단계 해결 마법사(`TroubleshootHandoffBanner` · `TroubleshootWizardModal`)** 추가 및 7~17차 자아성찰·구형 OS 전수 검증 심층 점검 반영
- **`v1.2.0` (2026-11-19 · `MINOR`)**: 실시간 작업 진행 모션창(`WorkProgressModal`: 듀얼 링 모션·실시간 단계 목록·경과 시간·1.5초 자동 닫힘/오류 유지·포커스/스크롤 잠금) 주요 작업 11종 도입 및 6차 자아성찰 심층 점검(`handleExpirySecurityRollback`·`handleApplyOsPatch` 오류 검증, `applyLocationProfileBatch` `validShares` 인덱스 정렬, `prefers-reduced-motion` 개선)
- **`v1.1.5` (2026-11-19 · `PATCH`)**: 5차 자아성찰 심층 점검 — `secedit` INF `[System.Text.Encoding]::Unicode` 명시 & `SeDenyNetworkLogonRight` 비게스트 따옴표 보존, `c_mount` `/`·`*` 암호 `net.exe` 충돌 회피 및 Guest Win32 Null 세션(`''`/`''`) 폴백 추가, `syncLiveState` 공유 `folderPath`·드라이브 UNC 변경 감지 강화
- **`v1.1.4` (2026-11-19 · `PATCH`)**: 4차 심층 점검 — 무비밀번호(Guest) 마운트 `Guest: 시스템 오류 86`·`1223` 근본 해결 (`WNetAddConnection2` · `ProcessStartInfo` 원시 빈 암호 전달, 호스트 `*-501` 빈 암호(`/passwordreq:no`)·`S-1-5-7` 공유 권한, `LimitBlankPasswordUse=0` 정렬, `secedit` UTF-16LE INF `ReadAllLines` 보강)
- **`v1.1.3` (2026-11-19 · `PATCH`)**: 3차 자아성찰 심층 점검 — 포터블 교체 전 기존 EXE 백업·복사 후 PE(`MZ`) 검증 및 실패 시 자동 롤백, 업데이터 `spawn` 오류 시 `exitTimer` 취소 가드, 이름 변경 `.location.json` 폴백 조회·삭제, 클라이언트/사용장소 자격증명 캐시 복원 보강
- **`v1.1.2` (2026-11-19 · `PATCH`)**: 2차 자아성찰 심층 점검 — HTTPS 리다이렉트·이중 교체 가드, 장소 일괄 적용 암호 복원/차단, 정책 적용 후 OS 상태 재동기화, 오프라인 USB `.bat` 1385 방어, 모달·업데이터 UI 버그 수정
- **`v1.1.1` (2026-11-19 · `PATCH`)**: Win 11 25H2 ↔ 24H2 공유 오류 1385(`SeDenyNetworkLogonRight`)·1223(`stdin` 격리)·UTF-16LE 콘솔 깨짐·USB 정책 스냅샷 동기화 수정
- **`v1.1.0` (2026-11-18 · `MINOR`)**: 사용장소 프로필(`.location.json`)·1클릭 일괄 적용, GitHub 포터블 자동 교체(Self-Replace), Win 7 UI/PS 2.0 호환성 개선, GitHub Core Tree(`.gitignore`) 정비 및 1차 심층 점검 버그 수정
- **`v1.0.0` (2026-11-16 · `MAJOR`)**: AhBi_Share_OneClick 정식 출범, 구형 OS 공유(Win 7/8 ⇄ Win 10/11) 2단계 브릿지·오프라인 키트, Lite/Win7/Setup 배포 체계 확립

---

## 👨‍💻 제작자 및 공식 링크
- **개발자 · 저작권**: **AhBiYout** (`Copyright © 2026 AhBiYout. All rights reserved.`)
- **소속회사**: [(주)청운정보시스템 (cisnet.co.kr)](https://www.cisnet.co.kr)
- **GitHub 저장소**: https://github.com/ahbiyout-all/AhBiShare-OneClick
- **공식 구글 블로그**: https://ahbiyoutvibe.blogspot.com/
- **라이선스**: [MIT License](../LICENSE)
