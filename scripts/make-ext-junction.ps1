$ErrorActionPreference = 'Stop'
$needle = [string]([char]0x7B80) + [string]([char]0x5386)  # jian-li
$cands = Get-ChildItem 'C:\Users\86135\Desktop' -Directory |
  Where-Object { $_.Name.Contains($needle) -and (Test-Path (Join-Path $_.FullName 'dist\manifest.json')) }
$t = $cands | Select-Object -First 1
if (-not $t) { Write-Output 'PLUGIN_DIST_NOT_FOUND'; exit 1 }
Write-Output ("target=" + $t.FullName)
if (Test-Path 'C:\resume-ext-dist') { cmd /c rmdir 'C:\resume-ext-dist' }
New-Item -ItemType Junction -Path 'C:\resume-ext-dist' -Target (Join-Path $t.FullName 'dist') | Out-Null
Write-Output ("junction_ok=" + (Test-Path 'C:\resume-ext-dist\manifest.json'))
