; Makes the installer. Called with Arch (x64 or arm64), Version and Files, the folder of the published app.
#define Name "Fieldcopy"

[Setup]
AppId=net.fieldcopy.windows
AppName={#Name}
AppVersion={#Version}
AppPublisher={#Name}
AppPublisherURL=https://fieldcopy.net/
; For this user only, so that no administrator is needed.
PrivilegesRequired=lowest
DefaultDirName={autopf}\{#Name}
DisableDirPage=yes
DisableProgramGroupPage=yes
DisableReadyPage=yes
#if Arch == "arm64"
ArchitecturesAllowed=arm64
ArchitecturesInstallIn64BitMode=arm64
#else
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
#endif
MinVersion=10.0.19041
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
SetupIconFile=..\app\Assets\icon.ico
UninstallDisplayIcon={app}\Fieldcopy.exe
CloseApplications=yes
OutputDir=..\out
OutputBaseFilename=Fieldcopy_{#Version}_windows_{#Arch}

[Files]
Source: "{#Files}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs

[InstallDelete]
; What an earlier version had and this one doesn't.
Type: files; Name: "{app}\*.dll"

[Icons]
Name: "{autoprograms}\{#Name}"; Filename: "{app}\Fieldcopy.exe"

[Run]
Filename: "{app}\Fieldcopy.exe"; Description: "Open {#Name}"; Flags: nowait postinstall skipifsilent
