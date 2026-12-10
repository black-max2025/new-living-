# Tests the real Living-Ideas-Setup.exe: repeated clean installs, upgrade from the stable release, uninstall, start after install.
param([string]$Setup, [string]$OldSetup)
$ErrorActionPreference = 'Continue'; $res = @(); function Rec($n,$ok,$i){ $script:res += [pscustomobject]@{name=$n;ok=[bool]$ok;info="$i"}; "$(if($ok){'PASS'}else{'FAIL'}) $n :: $i" }
$progs = "$env:LOCALAPPDATA\Programs"
function Find-App { Get-ChildItem -Path $progs -Recurse -Filter 'Living Ideas.exe' -ErrorAction SilentlyContinue | Select-Object -First 1 }
function Find-Un { Get-ChildItem -Path $progs -Recurse -Filter 'Uninstall*.exe' -ErrorAction SilentlyContinue | Select-Object -First 1 }
function Do-Uninstall { $u = Find-Un; if ($u) { $p = Start-Process -FilePath $u.FullName -ArgumentList '/S' -Wait -PassThru; Start-Sleep 4; return $p.ExitCode } return $null }
function Do-Install($exe) { $sw = [Diagnostics.Stopwatch]::StartNew(); $p = Start-Process -FilePath $exe -ArgumentList '/S' -Wait -PassThru; $sw.Stop(); Start-Sleep 3; return @{ code = $p.ExitCode; s = [math]::Round($sw.Elapsed.TotalSeconds,1) } }
function Launch-Check($label) {
  $a = Find-App; if (-not $a) { Rec "$label starts" $false 'exe missing'; return }
  $pr = Start-Process -FilePath $a.FullName -PassThru; Start-Sleep 12; $alive = -not $pr.HasExited
  $kids = (Get-Process | Where-Object { $_.ProcessName -like 'Living*' }).Count
  Rec "$label starts and stays running 12 s" $alive "processes=$kids"
  Get-Process | Where-Object { $_.ProcessName -like 'Living*' } | Stop-Process -Force -ErrorAction SilentlyContinue; Start-Sleep 3
}
# 1) several clean installs in a row (the first run on a fresh machine is the case that crashed before)
for ($i = 1; $i -le 4; $i++) {
  Do-Uninstall | Out-Null; Remove-Item "$progs\*iving*" -Recurse -Force -ErrorAction SilentlyContinue
  $before = (Find-App) -ne $null; $r = Do-Install $Setup; $a = Find-App
  $n = if ($a) { (Get-ChildItem $a.DirectoryName -Recurse -File -ErrorAction SilentlyContinue | Measure-Object).Count } else { 0 }
  Rec "clean install #$i" ($r.code -eq 0 -and $a -and $n -gt 100) "exit=$($r.code) seconds=$($r.s) files=$n exe=$([bool]$a) leftoverBefore=$before"
  if ($r.code -ne 0) { Get-WinEvent -FilterHashtable @{LogName='Application'; Level=2} -MaxEvents 3 -ErrorAction SilentlyContinue | ForEach-Object { "  event: $($_.ProviderName): $($_.Message.Substring(0,[Math]::Min(300,$_.Message.Length)))" } }
  if ($i -eq 1 -or $i -eq 4) { Launch-Check "after clean install #$i" }
}
# 2) upgrade from the stable release over an existing install, keeping user data
Do-Uninstall | Out-Null; Remove-Item "$progs\*iving*" -Recurse -Force -ErrorAction SilentlyContinue
if ($OldSetup -and (Test-Path $OldSetup)) {
  $o = Do-Install $OldSetup; $a0 = Find-App; Rec "stable release installs" ($o.code -eq 0 -and $a0) "exit=$($o.code)"
  $ver0 = if ($a0) { (Get-Item $a0.FullName).VersionInfo.FileVersion } else { '' }
  $d = "$env:APPDATA\Living Ideas"; New-Item -ItemType Directory -Force $d | Out-Null; Set-Content "$d\upgrade-marker.txt" 'keep me'
  $n = Do-Install $Setup; $a1 = Find-App; $ver1 = if ($a1) { (Get-Item $a1.FullName).VersionInfo.FileVersion } else { '' }
  Rec "upgrade over the stable release" ($n.code -eq 0 -and $a1) "exit=$($n.code) old=$ver0 new=$ver1"
  Rec "upgrade keeps user data" (Test-Path "$d\upgrade-marker.txt") "$d"
  Launch-Check 'after upgrade'
} else { R 'upgrade test' $false 'stable Setup not available' }
# 3) uninstall
$u = Do-Uninstall; $left = Find-App
Rec "uninstall removes the app" ($u -eq 0 -and -not $left) "exit=$u exeLeft=$([bool]$left)"

# 4) crash diagnosis: which condition makes the 2nd+ install of the same Setup crash?
Do-Uninstall | Out-Null; Start-Sleep 5
$tmp = Join-Path $env:RUNNER_TEMP 'setupcopies'; New-Item -ItemType Directory -Force $tmp | Out-Null
function Diag($label, $exe, $wait) { if ($wait) { Start-Sleep $wait }; Do-Uninstall | Out-Null; Start-Sleep 3; $r = Do-Install $exe; Rec "diag $label" ($r.code -eq 0 -and (Find-App)) "exit=$($r.code) s=$($r.s)" }
Diag 'A same file, immediate' $Setup 0
Diag 'B same file again, immediate' $Setup 0
$c1 = Join-Path $tmp 'Copy1.exe'; Copy-Item $Setup $c1; Diag 'C fresh copy, immediate' $c1 0
Diag 'D same fresh copy, immediate' $c1 0
Diag 'E same file after 45 s wait' $Setup 45
Diag 'F same file after 45 s wait again' $Setup 45
$res | ConvertTo-Json | Set-Content installer-report.json
$bad = ($res | Where-Object { -not $_.ok }).Count; "SUMMARY $(($res.Count)-$bad)/$($res.Count) passed"; if ($bad) { exit 1 }
