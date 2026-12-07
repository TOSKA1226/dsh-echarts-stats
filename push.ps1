# 建好远程空仓库后，双击或在 PowerShell 里跑：
#   .\push.ps1
# 若仓库名/账号不同，改下面这一行：
$Repo = "TOSKA1226/dsh-echarts-stats"

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

# 用一份临时 git 配置，绕开全局的 gh-proxy 改写（那套只适合 fetch），
# 同时保留 gh 的凭据助手，让 push 走登录态。
$cfg = Join-Path $env:TEMP "gitcfg-push-echarts"
@"
[user]
	name = toska
	email = TOSKA1226@users.noreply.github.com
[credential "https://github.com"]
	helper = !'C:/Program Files/GitHub CLI/gh.exe' auth git-credential
"@ | Set-Content $cfg -Encoding UTF8

$env:GIT_CONFIG_GLOBAL = $cfg

git remote remove origin 2>$null
git remote add origin "https://github.com/$Repo.git"

Write-Host "推送到 https://github.com/$Repo ..." -ForegroundColor Cyan
git push -u origin main
if ($LASTEXITCODE -eq 0) {
    Write-Host ""
    Write-Host "完成：https://github.com/$Repo" -ForegroundColor Green
} else {
    Write-Host ""
    Write-Host "推送失败。多半是凭据问题，在任意终端跑一次：" -ForegroundColor Yellow
    Write-Host "  gh auth refresh -h github.com -s repo" -ForegroundColor Yellow
    Write-Host "然后重新执行本脚本。" -ForegroundColor Yellow
}
