; AhBi_Share_OneClick - Inno Setup Installer Script
; Unpacked Multi-File Install + Process Kill + Uninstall/Overwrite Prompt + Silent Install + Firewall Rules

#define AppName "AhBi_Share_OneClick"
#ifndef AppVersion
  #define AppVersion "1.6.0"
#endif
#define AppPublisher "AhBiYout"
#define AppCopyright "Copyright (c) 2026 AhBiYout. All rights reserved."
#define AppURL "https://github.com/ahbiyout-all/AhBiShare-OneClick"
#ifdef LiteEdition
  #define AppExeName "AhBi_Share_OneClick_Lite.exe"
  #define AppDisplayTitle "AhBi_Share_OneClick Lite"
#else
  #define AppExeName "AhBi_Share_OneClick.exe"
  #define AppDisplayTitle "AhBi_Share_OneClick"
#endif

[Setup]
AppId={{C78A43E8-2E11-4B33-91EC-5D9F48C8B101}
AppName={#AppDisplayTitle}
AppVersion={#AppVersion}
AppVerName={#AppDisplayTitle} v{#AppVersion}
AppPublisher={#AppPublisher}
AppCopyright={#AppCopyright}
AppPublisherURL={#AppURL}
AppSupportURL={#AppURL}
AppUpdatesURL={#AppURL}
DefaultDirName={autopf}\AhBi_Share_OneClick
DefaultGroupName={#AppName}
AllowNoIcons=yes
LicenseFile=..\LICENSE
OutputDir=..\release
#ifdef LiteEdition
OutputBaseFilename=AhBi_Share_OneClick-Lite-Setup_v{#AppVersion}
#else
OutputBaseFilename=AhBi_Share_OneClick-Setup_v{#AppVersion}
#endif
Compression=lzma2/max
SolidCompression=yes
PrivilegesRequired=admin
ArchitecturesAllowed=x64
ArchitecturesInstallIn64BitMode=x64
SetupIconFile=..\icon.ico
UninstallDisplayIcon={app}\{#AppExeName}
UninstallDisplayName={#AppDisplayTitle} v{#AppVersion}
DisableProgramGroupPage=yes

[Languages]
Name: "korean"; MessagesFile: "compiler:Languages\Korean.isl"
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked

[Files]
; Unpacked multi-file install only (strictly excludes docs, portable JSONs, and temporary files)
#ifdef LiteEdition
Source: "..\release-lite\win-unpacked\*"; DestDir: "{app}"; Excludes: "*.portable.json,*.log,*.tmp,docs\*"; Flags: ignoreversion recursesubdirs createallsubdirs
#else
Source: "..\release\win-unpacked\*"; DestDir: "{app}"; Excludes: "*.portable.json,*.log,*.tmp,docs\*"; Flags: ignoreversion recursesubdirs createallsubdirs
#endif
Source: "..\LICENSE"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\NOTICE"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\THIRD-PARTY-NOTICES.md"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{group}\{#AppName}"; Filename: "{app}\{#AppExeName}"
Name: "{group}\{#AppName} 제거 (Uninstall)"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\{#AppExeName}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#AppExeName}"; Description: "{cm:LaunchProgram,{#StringChange(AppName, '&', '&&')}}"; Flags: nowait postinstall skipifsilent

[Code]
function GetPreviousUninstallString(): String;
var
  RegPath: String;
  UninstallStr: String;
begin
  Result := '';
  RegPath := 'Software\Microsoft\Windows\CurrentVersion\Uninstall\{C78A43E8-2E11-4B33-91EC-5D9F48C8B101}_is1';
  if RegQueryStringValue(HKLM, RegPath, 'UninstallString', UninstallStr) then
    Result := RemoveQuotes(UninstallStr)
  else if RegQueryStringValue(HKCU, RegPath, 'UninstallString', UninstallStr) then
    Result := RemoveQuotes(UninstallStr);
end;

function HasWebView2Runtime(): Boolean;
var
  Ver: String;
begin
  Result := False;
  if RegQueryStringValue(HKLM, 'SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', Ver) and (Ver <> '') then
    Result := True
  else if RegQueryStringValue(HKLM, 'SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', Ver) and (Ver <> '') then
    Result := True
  else if RegQueryStringValue(HKCU, 'SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', Ver) and (Ver <> '') then
    Result := True;
end;

function InitializeSetup(): Boolean;
var
  ResultCode: Integer;
  PrevUninstall: String;
  Choice: Integer;
begin
  Result := True;

  // 1. Force terminate running instances across all editions before install/upgrade
  Exec('taskkill.exe', '/f /im {#AppExeName}', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Exec('taskkill.exe', '/f /im AhBi_Share_OneClick.exe', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Exec('taskkill.exe', '/f /im AhBi_Share_OneClick_Lite.exe', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Exec('taskkill.exe', '/f /im AhBi_Share_OneClick_Win7.exe', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Exec('taskkill.exe', '/f /im AhBi_Share_OneClick_v{#AppVersion}.exe', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Exec('taskkill.exe', '/f /im AhBi_Share_OneClick-Lite_v{#AppVersion}.exe', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Exec('taskkill.exe', '/f /im AhBi_Share_OneClick_Win7_v{#AppVersion}.exe', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  // Legacy executable names cleanup for seamless upgrades from older builds
  Exec('taskkill.exe', '/f /im AhBiShare_OneClick.exe', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Exec('taskkill.exe', '/f /im AhBiShare_OneClick_Lite.exe', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Exec('taskkill.exe', '/f /im AhBiShare_OneClick_Win7.exe', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Exec('taskkill.exe', '/f /im AhBiShare_OneClick_v{#AppVersion}.exe', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Exec('taskkill.exe', '/f /im AhBiShare_OneClick-Lite_v{#AppVersion}.exe', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Exec('taskkill.exe', '/f /im AhBiShare_OneClick_Win7_v{#AppVersion}.exe', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);

#ifdef LiteEdition
  // 1-b. Inform interactive users if Microsoft Edge WebView2 Runtime is missing on older Windows 10 builds
  if (not WizardSilent()) and (not HasWebView2Runtime()) then
  begin
    Choice := MsgBox(
      'Microsoft Edge WebView2 런타임이 시스템에 감지되지 않았습니다.' + #13#10 +
      'AhBi_Share_OneClick Lite(Tauri WebView2) 실행에는 Windows 10/11 WebView2 런타임이 필요합니다.' + #13#10 +
      '(Windows 7/8.1 또는 구형 Windows 10 환경에서는 Standard 또는 Win7 에디션 사용을 권장합니다.)' + #13#10#13#10 +
      '그래도 설치를 계속 진행하시겠습니까?',
      mbConfirmation, MB_YESNO
    );
    if Choice = IDNO then
    begin
      Result := False;
      Exit;
    end;
  end;
#endif

  // 2. Check existing installation and ask user to Uninstall or Overwrite (skipped in /SILENT or /VERYSILENT mode)
  PrevUninstall := GetPreviousUninstallString();
  if (PrevUninstall <> '') and (not WizardSilent()) then
  begin
    Choice := MsgBox(
      '기존에 설치된 AhBi_Share_OneClick이 감지되었습니다.' + #13#10 +
      '[예(Yes)] 기존 앱을 먼저 제거한 뒤 새로 설치합니다.' + #13#10 +
      '[아니오(No)] 기존 경로에 덮어쓰기(업데이트)로 설치합니다.' + #13#10 +
      '[취소(Cancel)] 설치를 중단합니다.',
      mbConfirmation, MB_YESNOCANCEL
    );
    if Choice = IDCANCEL then
    begin
      Result := False;
      Exit;
    end
    else if Choice = IDYES then
    begin
      Exec(PrevUninstall, '/VERYSILENT /NORESTART /SUPPRESSMSGBOXES', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
    end;
  end;
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  ResultCode: Integer;
  AppExePath: String;
  StaleExePath: String;
begin
  if CurStep = ssInstall then
  begin
#ifdef LiteEdition
    StaleExePath := ExpandConstant('{app}\AhBi_Share_OneClick.exe');
#else
    StaleExePath := ExpandConstant('{app}\AhBi_Share_OneClick_Lite.exe');
#endif
    if FileExists(StaleExePath) then
      DeleteFile(StaleExePath);
    // Remove legacy executable names if upgrading from older builds
    StaleExePath := ExpandConstant('{app}\AhBiShare_OneClick.exe');
    if FileExists(StaleExePath) then
      DeleteFile(StaleExePath);
    StaleExePath := ExpandConstant('{app}\AhBiShare_OneClick_Lite.exe');
    if FileExists(StaleExePath) then
      DeleteFile(StaleExePath);
  end
  else if CurStep = ssPostInstall then
  begin
    AppExePath := ExpandConstant('{app}\{#AppExeName}');
    // Quietly register firewall rules using both base name and version-suffixed app name
    Exec('netsh.exe', 'advfirewall firewall delete rule name="AhBiShare_OneClick"', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
    Exec('netsh.exe', 'advfirewall firewall delete rule name="AhBiShare_OneClick_v{#AppVersion}"', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
    Exec('netsh.exe', 'advfirewall firewall delete rule name="AhBi_Share_OneClick"', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
    Exec('netsh.exe', 'advfirewall firewall add rule name="AhBi_Share_OneClick" dir=in action=allow program="' + AppExePath + '" enable=yes profile=any', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);

    Exec('netsh.exe', 'advfirewall firewall delete rule name="AhBi_Share_OneClick_v{#AppVersion}"', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
    Exec('netsh.exe', 'advfirewall firewall add rule name="AhBi_Share_OneClick_v{#AppVersion}" dir=in action=allow program="' + AppExePath + '" enable=yes profile=any', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  end;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  ResultCode: Integer;
begin
  if CurUninstallStep = usUninstall then
  begin
    Exec('taskkill.exe', '/f /im {#AppExeName}', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
    Exec('taskkill.exe', '/f /im AhBi_Share_OneClick.exe', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
    Exec('taskkill.exe', '/f /im AhBi_Share_OneClick_Lite.exe', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
    Exec('taskkill.exe', '/f /im AhBiShare_OneClick.exe', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
    Exec('taskkill.exe', '/f /im AhBiShare_OneClick_Lite.exe', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
    Exec('netsh.exe', 'advfirewall firewall delete rule name="AhBi_Share_OneClick"', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
    Exec('netsh.exe', 'advfirewall firewall delete rule name="AhBi_Share_OneClick_v{#AppVersion}"', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
    Exec('netsh.exe', 'advfirewall firewall delete rule name="AhBiShare_OneClick"', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
    Exec('netsh.exe', 'advfirewall firewall delete rule name="AhBiShare_OneClick_v{#AppVersion}"', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  end;
end;
