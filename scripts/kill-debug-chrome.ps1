$procs = Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*chrome-mcp-profile*' }
foreach ($p in $procs) { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue }
Start-Sleep -Seconds 2
$left = Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*chrome-mcp-profile*' }
if ($left) { Write-Output ("still running: " + $left.Count) } else { Write-Output "killed" }
