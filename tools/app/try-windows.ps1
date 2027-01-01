# Installs the app, listens to a recording of Morse, and takes pictures of every page.
param([string]$Setup, [string]$Out)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Drawing, System.Windows.Forms
Add-Type -Namespace Try -Name Win -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
[DllImport("user32.dll")] public static extern void keybd_event(byte key, byte scan, uint how, UIntPtr more);
[DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr window, IntPtr to, uint how);
[DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr window, int x, int y, int width, int height, bool draw);
'@
[void][Try.Win]::SetProcessDPIAware()
# The screen is small at first. Not every kind of Windows has this.
try { Set-DisplayResolution -Width 1920 -Height 1080 -Force } catch { 'The screen stays as it is' }
New-Item -ItemType Directory -Force $Out, data | Out-Null
$data = (Resolve-Path data).Path

# A contact at 20 words a minute, at 600 Hz.
$codes = @{ A = '.-'; B = '-...'; C = '-.-.'; D = '-..'; E = '.'; F = '..-.'; G = '--.'; H = '....'; I = '..'; J = '.---'; K = '-.-'; L = '.-..'; M = '--'; N = '-.'; O = '---'; P = '.--.'; Q = '--.-'; R = '.-.'; S = '...'; T = '-'; U = '..-'; V = '...-'; W = '.--'; X = '-..-'; Y = '-.--'; Z = '--..'; '0' = '-----'; '1' = '.----'; '2' = '..---'; '3' = '...--'; '4' = '....-'; '5' = '.....'; '6' = '-....'; '7' = '--...'; '8' = '---..'; '9' = '----.'; '?' = '..--..' }
Add-Type -TypeDefinition @'
using System; using System.IO; using System.Collections.Generic; using System.Collections;
public static class Morse {
  public static void Write(string path, string[] turns, Hashtable codes) {
    const int rate = 16000; var dit = rate * 60 / 1000; var noise = new Random(1); var all = new List<short>();
    for (var t = 0; t < turns.Length; t++) {
      var hz = t % 2 == 0 ? 600.0 : 660.0; var keys = new string('0', 20);
      foreach (var c in turns[t]) {
        if (c == ' ') { keys += "0000"; continue; }
        foreach (var x in (string)codes[c.ToString()]) keys += x == '.' ? "10" : "1110";
        keys += "00";
      }
      keys += new string('0', 25);
      for (var i = 0; i < keys.Length * dit; i++) {
        var tone = keys[i / dit] == '1' ? Math.Sin(2 * Math.PI * hz * i / rate) * 6000 : 0;
        all.Add((short)(tone + noise.Next(-700, 700)));
      }
    }
    using (var file = new BinaryWriter(File.Create(path))) {
      file.Write(new byte[24]); file.Write(rate); file.Write(new byte[16]);
      foreach (var x in all) file.Write(x);
    }
  }
}
'@
[Morse]::Write("$data\morse.wav", @('CQ CQ DE W1ABC W1ABC K', 'W1ABC DE K7XYZ K7XYZ K', 'K7XYZ DE W1ABC GM TNX FER CALL UR RST 599 599 NAME BOB BOB QTH BOSTON HW? K7XYZ DE W1ABC K'), $codes)
$settings = @{ mode = 'conversation'; history = $true; input = "file:$data\morse.wav"; log = @{ call = 'K7XYZ'; frequency = '14.060'; mode = 'CW' } }
[IO.File]::WriteAllText("$data\settings.json", ($settings | ConvertTo-Json))

$install = Start-Process $Setup '/VERYSILENT', '/SUPPRESSMSGBOXES', '/LOG=setup.log' -Wait -PassThru
if ($install.ExitCode) { Get-Content setup.log -Tail 40; throw "The installer failed: $($install.ExitCode)" }
$folder = "$env:LOCALAPPDATA\Programs\Fieldcopy"
"Installed: {0:N0} MB, installer {1:N0} MB" -f ((Get-ChildItem $folder -Recurse | Measure-Object Length -Sum).Sum / 1MB), ((Get-Item $Setup).Length / 1MB)

$env:FIELDCOPY_DATA = $data
$app = Start-Process "$folder\Fieldcopy.exe" -PassThru
function Fail([string]$why) {
  # Windows takes a moment to write down why it closed.
  Start-Sleep 8
  if (Test-Path "$data\error.txt") { Get-Content "$data\error.txt" }
  Get-WinEvent -FilterHashtable @{ LogName = 'Application'; StartTime = (Get-Date).AddMinutes(-10) } -ErrorAction Ignore |
    Where-Object { $_.ProviderName -in '.NET Runtime', 'Application Error', 'Windows Error Reporting' } | Select-Object -First 6 | ForEach-Object { $_.Message }
  throw $why
}
for ($i = 0; $i -lt 60 -and $app.MainWindowHandle -eq [IntPtr]::Zero; $i++) { Start-Sleep 1; $app.Refresh(); if ($app.HasExited) { Fail "It closed: $($app.ExitCode)" } }
if ($app.MainWindowHandle -eq [IntPtr]::Zero) { Fail 'No window appeared' }
$window = [Windows.Automation.AutomationElement]::FromHandle($app.MainWindowHandle)

function Find([string]$name, [int]$wait = 15) {
  $is = New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::NameProperty), $name
  for ($i = 0; $i -lt $wait * 4; $i++) {
    if ($app.HasExited) { Fail "It closed: $($app.ExitCode)" }
    $all = try { $window.FindAll('Descendants', $is) } catch { @() }
    foreach ($found in $all) { if ($found.Current.IsEnabled -and $found.Current.ControlType.ProgrammaticName -notin 'ControlType.Text', 'ControlType.ToolTip') { return $found } }
    Start-Sleep -Milliseconds 250
  }
  Fail "Not found: $name"
}
# The window has a button of the same name.
function Close-Dialog {
  $is = New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::AutomationIdProperty), 'CloseButton'
  $found = $window.FindFirst('Descendants', $is)
  if ($found) { $found.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke(); Start-Sleep 1 }
}
# The main button of a dialog. Something else can have the same name.
function Confirm-Dialog {
  $is = New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::AutomationIdProperty), 'PrimaryButton'
  for ($i = 0; $i -lt 40; $i++) {
    $found = $window.FindFirst('Descendants', $is)
    $pattern = $null
    if ($found -and $found.Current.IsEnabled -and $found.TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern, [ref]$pattern)) {
      $pattern.Invoke()
      Start-Sleep 1
      return
    }
    Start-Sleep -Milliseconds 250
  }
  Fail 'The dialog has no button to press'
}
function Press([string]$name) {
  "Press $name, $(Get-Date -Format 'mm:ss')"
  $found = Find $name
  foreach ($kind in [Windows.Automation.SelectionItemPattern], [Windows.Automation.InvokePattern], [Windows.Automation.TogglePattern]) {
    $pattern = $null
    if ($found.TryGetCurrentPattern($kind::Pattern, [ref]$pattern)) {
      if ($pattern -is [Windows.Automation.SelectionItemPattern]) { $pattern.Select() }
      elseif ($pattern -is [Windows.Automation.InvokePattern]) { $pattern.Invoke() }
      else { $pattern.Toggle() }
      Start-Sleep -Milliseconds 900
      return
    }
  }
  Fail "Can't be pressed: $name"
}
function Type-Keys([string]$text) {
  # Windows only lets a program change the window in front right after a key was pressed.
  [Try.Win]::keybd_event(0x87, 0, 0, [UIntPtr]::Zero); [Try.Win]::keybd_event(0x87, 0, 2, [UIntPtr]::Zero)
  [void][Try.Win]::SetForegroundWindow($app.MainWindowHandle)
  Start-Sleep -Milliseconds 300
  [Windows.Forms.SendKeys]::SendWait($text)
}
# Keys don't arrive on every kind of Windows, so the text is then put in.
function Type-Place([string]$text) {
  Type-Keys $text
  $is = New-Object Windows.Automation.AndCondition (New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::ControlTypeProperty), ([Windows.Automation.ControlType]::Edit)),
    (New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::NameProperty), 'Town, coordinates, locator or callsign')
  $box = $window.FindFirst('Descendants', $is)
  if (-not $box) { 'The box was not found'; return }
  $value = $box.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern)
  if (-not $value.Current.Value) { 'Put in without keys'; $value.SetValue($text) }
}
function Type-In([string]$name, [string]$text) {
  (Find $name).GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern).SetValue($text)
}
function Picture([string]$name) {
  [void][Try.Win]::SetForegroundWindow($app.MainWindowHandle)
  Start-Sleep -Milliseconds 700
  $r = $window.Current.BoundingRectangle
  $image = New-Object Drawing.Bitmap ([int]$r.Width), ([int]$r.Height)
  $draw = [Drawing.Graphics]::FromImage($image)
  # The window alone, as Windows can show something over it on a new computer.
  $to = $draw.GetHdc()
  [void][Try.Win]::PrintWindow($app.MainWindowHandle, $to, 2)
  $draw.ReleaseHdc($to)
  $image.Save("$Out\$name.png")
  # Also in the log, where it can be seen without a download.
  $small = New-Object IO.MemoryStream
  $image.Save($small, [Drawing.Imaging.ImageFormat]::Png)
  "PICTURE $name"
  [Convert]::ToBase64String($small.ToArray()) -replace '(.{8000})', "`$1`n"
  'END'
  $draw.Dispose(); $image.Dispose()
}

[void][Try.Win]::MoveWindow($app.MainWindowHandle, 0, 0, 1240, 760, $true)
Start-Sleep 2
Picture '1-start'
Press 'Start listening'
Start-Sleep 2
Press 'Record'
Start-Sleep 73
Picture '2-conversation'
Press 'Tuning'
Picture '3-tuning'
Press 'Tuning'
Press 'Log W1ABC'
Picture '4-log'
Press 'Log contact'
Press 'Fast'
Start-Sleep 14
Picture '5-fast'
Press 'Logbook'
Picture '6-elsewhere'
Press 'Back to the decoder'
Press 'Stop'
Press 'Logbook'
# A narrow window has a button in place of the form.
$narrow = $window.Current.BoundingRectangle.Width -lt 1090
foreach ($call in 'DL1ABC', 'VK7WW', 'W1ABC') { if ($narrow) { Press 'New contact' }; Type-In 'Callsign' $call; Start-Sleep -Milliseconds 300; if ($call -eq 'W1ABC') { Picture '7-logbook' }; Press 'Log contact' }
Picture '8-logged'
Press 'History'
Picture '9-history'
Press 'Recordings'
Press 'Play'
Start-Sleep 3
Picture '9a-recordings'
Press 'Correct text'
Start-Sleep 1
Picture '9b-correct'
Press 'Back to recordings'
Press 'Settings'
Press 'Check for updates'
Start-Sleep 4
Picture '10-settings'
Press 'Export backup'
Picture '10a-export'
Close-Dialog
Press 'Licenses'
Picture '11-licenses'
Close-Dialog
# What goes wrong in one part doesn't keep the others from being tried.
$wrong = @()
function Part([string]$name, [scriptblock]$do) {
  try { & $do } catch {
    if ($app.HasExited) { throw }
    "Failed in ${name}: $_"
    Picture "wrong-$name"
    Close-Dialog
    $script:wrong += $name
  }
}
Part 'Shack' {
  Press 'Shack'
  Press 'Enter your station'
  Start-Sleep 1
  # The dialog starts in its box.
  Type-Place 'london'
  Start-Sleep 2
  Picture '27-station'
  Confirm-Dialog
  Start-Sleep 20
  Picture '28-shack'
  Press 'Find a place'
  Start-Sleep 1
  # The dialog starts in its box.
  Type-Place 'tokyo'
  Start-Sleep 2
  Confirm-Dialog
  foreach ($i in 1..3) { Press 'Zoom in' }
  Start-Sleep 4
  Picture '29-place'
  Press 'Space weather'
  Press 'Full screen'
  Start-Sleep 3
  Picture '30-full'
  Press 'Exit full screen'
}
Part 'Keyer' {
  Press 'Keyer'
  foreach ($i in 1..3) { Press 'Key'; Start-Sleep -Milliseconds 300 }
  Picture '12-keyer'
  Press 'Keyboard'
  (Find 'Text to send').SetFocus()
  Type-Keys ('CQ TEST BT K1XYZ')
  Start-Sleep 5
  Picture '13-keyboard'
}
Part 'Practice' {
  Press 'Practice'
  Picture '14-welcome'
  Press 'I know the alphabet'
  Picture '15-practice'
  Press 'Learn'
  Picture '16-learn'
  Press 'Start level 1'
  Picture '17-teach'
  Press 'Next'
  Press 'Next'
  Press 'E'
  Picture '18-lesson'
  Press 'Back to Practice'
  Press 'Reference'
  Picture '19-reference'
}
Part 'Falling signals' {
  # The first with this name is the page.
  $parts = New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::NameProperty), 'Practice'
  @($window.FindAll('Descendants', $parts) | Where-Object { $_.GetSupportedPatterns().ProgrammaticName -contains 'SelectionItemPatternIdentifiers.Pattern' })[-1].GetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern).Select()
  Start-Sleep 1
  Press 'Falling signals'
  Picture '20-falling-start'
  Press 'Start'
  Start-Sleep 6
  Picture '21-falling'
  Press 'Back to Practice'
}
Part 'Word copy' {
  Press 'Word copy'
  Press 'Start'
  foreach ($key in 'C', 'A', 'T', 'Enter') { Press $key }
  Picture '22-words'
  Press 'Back to Practice'
}
Part 'Keying' {
  Press 'Keying'
  Press 'Start'
  foreach ($i in 1..4) { Press 'Key' }
  Picture '23-keying'
  Press 'Back to Practice'
}
Part 'Contacts' {
  Press 'Contacts'
  Picture '24-contacts-start'
  Press 'Start'
  Start-Sleep 20
  Picture '25-contacts'
  Press 'Check log'
  Picture '26-result'
  Press 'Back to Practice'
}
Part 'Language model' {
  Press 'Settings'
  Press 'Download model'
  Picture '31-downloading'
  [void](Find 'Delete model' 300)
  Picture '32-model'
  Press 'Decoder'
  # Copy can be pressed when the answer is complete.
  foreach ($what in 'Correct', 'Summarize') {
    if ($what -eq 'Summarize') { Press 'Conversation' }
    Press $what
    $copy = New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::AutomationIdProperty), 'PrimaryButton'
    for ($i = 0; $i -lt 180; $i++) {
      Start-Sleep 1
      $found = $window.FindFirst('Descendants', $copy)
      if ($found -and $found.Current.IsEnabled) { break }
    }
    Picture "33-$what"
    if ($i -eq 180) { Fail "No answer: $what" }
    Close-Dialog
  }
  Press 'Settings'
  Press 'Delete model'
  [void](Find 'Download model' 30)
}
$window.GetCurrentPattern([Windows.Automation.WindowPattern]::Pattern).Close()
if (-not $app.WaitForExit(15000)) { Fail "It didn't close" }
"Closed with $($app.ExitCode)"
if (-not (Get-Item "$data\log.db").Length) { throw 'No log' }
if ($wrong) { throw "Failed: $($wrong -join ', ')" }
