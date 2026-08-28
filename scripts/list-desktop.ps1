$ErrorActionPreference = 'Continue'
$dirs = Get-ChildItem 'C:\Users\86135\Desktop' -Directory
Write-Output ("dir_count=" + $dirs.Count)
$needle = [string]([char]0x7B80) + [string]([char]0x5386)
foreach ($d in $dirs) {
  $match = $d.Name.Contains($needle)
  Write-Output ("DIR [" + $d.Name + "] match=" + $match)
}
