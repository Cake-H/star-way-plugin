$sh = New-Object -ComObject Shell.Application
$sh.MinimizeAll()
Start-Sleep -Milliseconds 800
Add-Type -AssemblyName Microsoft.VisualBasic
$procs = Get-Process chrome | Where-Object { $_.MainWindowHandle -ne 0 }
$p = $procs | Where-Object { $_.MainWindowTitle -match '简历|ByteDance|字节' } | Select-Object -First 1
if (-not $p) { $p = $procs | Select-Object -First 1 }
if ($p) {
  [Microsoft.VisualBasic.Interaction]::AppActivate($p.Id)
  Start-Sleep -Milliseconds 600
  Write-Output ("activated: " + $p.MainWindowTitle)
} else {
  Write-Output "no chrome window found"
}
