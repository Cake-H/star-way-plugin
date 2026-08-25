@echo off
rem ============================================================
rem 启动"可被 Claude MCP 接管"的 Chrome（用于美团等站点自测）
rem
rem 1. 独立 user-data-dir + 9222 调试端口（Chrome 136+ 不允许
rem    默认配置目录开调试端口，必须用独立目录）
rem 2. 在此窗口【手动登录】美团 —— 挂接前无自动化标记，风控不拦
rem 3. Claude 侧 chrome-devtools-mcp 经 --browserUrl 挂载 9222，
rem    puppeteer.connect 不注入 webdriver 标记，登录态保持有效
rem 4. --load-extension 自动加载插件 dist；改代码 pnpm build 后
rem    在 chrome://extensions 点刷新即可测最新逻辑
rem
rem 注意：本文件必须保存为 GBK/ANSI 编码（cmd 按 ANSI 解析 bat，
rem 含中文路径用 UTF-8 会导致变量解析为空）。调试端口开放期间
rem 本机任何程序都能控制该浏览器，测完请直接关闭窗口。
rem ============================================================

set "PROFILE_DIR=%USERPROFILE%\chrome-mcp-profile"
set "EXT_DIR=C:\resume-ext-dist"

if not exist "%EXT_DIR%\manifest.json" (
  echo [错误] 找不到插件构建产物: %EXT_DIR%
  echo 请先在插件目录执行 pnpm build
  pause
  exit /b 1
)

echo 启动调试 Chrome ...
echo   配置目录: %PROFILE_DIR%
echo   加载插件: %EXT_DIR%
echo.
echo 启动后请在此窗口手动登录美团招聘，然后回到 Claude 继续。

start "" "C:\Program Files\Google\Chrome\Application\chrome.exe" --remote-debugging-port=9222 "--user-data-dir=%PROFILE_DIR%" "--load-extension=%EXT_DIR%" --disable-features=DisableLoadExtensionCommandLineSwitch --no-first-run --no-default-browser-check
