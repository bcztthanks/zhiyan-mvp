$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$frontendDir = Join-Path $root "frontend"

Write-Host "=== 1/3 构建纯浏览器在线版（build:pages）===" -ForegroundColor Cyan
Push-Location $frontendDir
pnpm.cmd run build:pages
if ($LASTEXITCODE -ne 0) { Pop-Location; throw "构建失败" }
Pop-Location

Write-Host "=== 2/3 打包并推送至 gh-pages 分支 ===" -ForegroundColor Cyan
$tmpPages = Join-Path $env:TEMP "zhiyan-gh-pages-deploy"
if (Test-Path $tmpPages) { Remove-Item -Recurse -Force $tmpPages }
New-Item -ItemType Directory -Force -Path $tmpPages | Out-Null
Copy-Item -Recurse -Force "$frontendDir\dist\*" $tmpPages
New-Item -ItemType File -Force -Path "$tmpPages\.nojekyll" | Out-Null

Push-Location $tmpPages
git init -b gh-pages | Out-Null
git add -A
git commit -m "deploy: update ZhiYan standalone web edition" | Out-Null
git remote add origin https://github.com/bcztthanks/zhiyan-mvp.git
git push -f origin gh-pages
$pushCode = $LASTEXITCODE
Pop-Location
Remove-Item -Recurse -Force $tmpPages
if ($pushCode -ne 0) { throw "推送 gh-pages 失败" }

Write-Host "=== 3/3 已触发更新！约 30 秒后生效：https://bcztthanks.github.io/zhiyan-mvp/ ===" -ForegroundColor Green
