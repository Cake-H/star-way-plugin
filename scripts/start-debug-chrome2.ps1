$chrome = "C:\Program Files\Google\Chrome\Application\chrome.exe"
if (-not (Test-Path $chrome)) { $chrome = "C:\Program Files (x86)\Google\Chrome\Application\chrome.exe" }
$args = @(
  '--remote-debugging-port=9222',
  "--user-data-dir=$env:USERPROFILE\chrome-mcp-profile",
  '--load-extension=C:\resume-ext-dist',
  '--disable-features=DisableLoadExtensionCommandLineSwitch',
  '--disable-quic',
  '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding',
  '--disable-background-timer-throttling',
  '--no-first-run',
  '--no-default-browser-check',
  'https://jobs.bytedance.com/campus/resume/edit'
)
Start-Process -FilePath $chrome -ArgumentList $args
Write-Output "launched"
