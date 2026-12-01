; PrintFlow installer (Inno Setup 6). Build it with installer\build.ps1, which publishes the
; service and add-in into build\app and passes AppVersion / BuildDir here.
;
; What it installs:
;   {app}                    self-contained PrintFlow service (no .NET needed) + the add-in UI + manifest,
;                            and PrintFlow.Tray.exe: the tray icon that shows the status and starts/stops it
;   Startup (all users)      starts the tray at sign-in, as that user, which starts the service so it
;                            can use their printers, Documents and open Excel/Explorer windows
;   Trusted Root (machine)   a localhost-only certificate, so Excel can load https://localhost:5281
; Each user's templates, history and settings stay in their Documents / AppData and survive uninstall.

#ifndef AppVersion
  #define AppVersion "1.0.0"
#endif
#ifndef BuildDir
  #define BuildDir "build"
#endif

[Setup]
AppId={{6C1E6B0B-3E0A-4F43-9E7B-5B8F6F1C2A91}
AppName=PrintFlow
AppVersion={#AppVersion}
AppVerName=PrintFlow {#AppVersion}
AppPublisher=PrintFlow
DefaultDirName={autopf}\PrintFlow
DefaultGroupName=PrintFlow
DisableProgramGroupPage=yes
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir=output
OutputBaseFilename=PrintFlowSetup-{#AppVersion}
SetupIconFile={#BuildDir}\printflow.ico
UninstallDisplayIcon={app}\PrintFlow.Tray.exe
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
CloseApplications=no

[Messages]
FinishedLabel=PrintFlow is installed and running.%n%nClose Excel completely and open it again: PrintFlow is on the Home tab.%n%nPrintFlow starts by itself whenever you sign in to Windows. Its icon next to the clock shows whether it's running; right-click it to stop or restart it.

[Files]
Source: "{#BuildDir}\app\*"; DestDir: "{app}"; Flags: recursesubdirs createallsubdirs ignoreversion

[Icons]
Name: "{commonstartup}\PrintFlow"; Filename: "{app}\PrintFlow.Tray.exe"; Parameters: "--background"; WorkingDir: "{app}"; Comment: "Starts the PrintFlow label service"
Name: "{group}\PrintFlow"; Filename: "{app}\PrintFlow.Tray.exe"; WorkingDir: "{app}"; Comment: "Status of the PrintFlow label service"
Name: "{group}\Uninstall PrintFlow"; Filename: "{uninstallexe}"

[Run]
Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; \
  Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\install.ps1"" -AppDir ""{app}"""; \
  Flags: runhidden waituntilterminated; StatusMsg: "Setting up the secure local connection for Excel..."
; Start the tray (and with it the service) as the signed-in user, not the elevated installer,
; so the add-in is registered for them. It opens the status window.
Filename: "{app}\PrintFlow.Tray.exe"; WorkingDir: "{app}"; Flags: runasoriginaluser nowait; StatusMsg: "Starting PrintFlow..."

[UninstallRun]
Filename: "{sys}\taskkill.exe"; Parameters: "/F /IM PrintFlow.Tray.exe"; Flags: runhidden; RunOnceId: "StopPrintFlowTray"
Filename: "{sys}\taskkill.exe"; Parameters: "/F /IM PrintFlow.Server.exe"; Flags: runhidden; RunOnceId: "StopPrintFlow"
Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; \
  Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\uninstall.ps1"""; \
  Flags: runhidden waituntilterminated; RunOnceId: "RemovePrintFlowCertificate"

[UninstallDelete]
; Created by install.ps1, not by Setup.
Type: files; Name: "{app}\appsettings.Production.json"
Type: files; Name: "{app}\localhost.pfx"
Type: files; Name: "{app}\install.log"

[Code]
// Stop a running copy so its files can be replaced on upgrade.
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Code: Integer;
begin
  // The tray first, or it would see the service stop and report it.
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/F /IM PrintFlow.Tray.exe', '', SW_HIDE, ewWaitUntilTerminated, Code);
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/F /IM PrintFlow.Server.exe', '', SW_HIDE, ewWaitUntilTerminated, Code);
  Sleep(800);
  Result := '';
end;
