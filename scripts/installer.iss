#ifndef AppVersion
  #error Supply AppVersion using npm run installer
#endif

[Setup]
AppId=MathPad.Desktop
AppName=Math Pad
AppVersion={#AppVersion}
AppPublisher=ALIve114514awa
AppPublisherURL=https://github.com/ALIve114514awa/MathPad
AppUpdatesURL=https://github.com/ALIve114514awa/MathPad/releases
VersionInfoVersion={#AppVersion}.0
VersionInfoProductName=Math Pad
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
PrivilegesRequired=lowest
DefaultDirName={localappdata}\Programs\MathPad
DisableProgramGroupPage=yes
UninstallDisplayIcon={app}\MathPad.exe
SetupIconFile=..\assets\mathpad.ico
OutputDir=..\out\installer
OutputBaseFilename=MathPad-Setup-{#AppVersion}-x64
WizardStyle=modern
Compression=lzma2/normal
SolidCompression=yes
RestartApplications=no

[Languages]
Name: "zhCN"; MessagesFile: "compiler:Languages\ChineseSimplified.isl"
Name: "en"; MessagesFile: "compiler:Default.isl"

[CustomMessages]
zhCN.LaunchMathPad=启动 Math Pad（首次启动后，点击屏幕左侧的悬浮球打开工作台）
en.LaunchMathPad=Start Math Pad (on first launch, click the floating button on the left to open the workspace)

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked

[Files]
Source: "..\out\MathPad-win32-x64\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{userprograms}\Math Pad"; Filename: "{app}\MathPad.exe"; AppUserModelID: "MathPad.Desktop"
Name: "{userdesktop}\Math Pad"; Filename: "{app}\MathPad.exe"; AppUserModelID: "MathPad.Desktop"; Tasks: desktopicon

[Run]
Filename: "{app}\MathPad.exe"; Description: "{cm:LaunchMathPad}"; Flags: nowait postinstall skipifsilent
