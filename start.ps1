param(
    [switch]$NoBrowser
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$backendDir = Join-Path $root "backend"
$frontendDir = Join-Path $root "frontend"

Write-Host "=== 启动「智言」ZhiYan v1 本地环境 ===" -ForegroundColor Cyan

# Start FastAPI backend
$backendProc = Start-Process -FilePath "python" `
    -ArgumentList "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8000", "--reload" `
    -WorkingDirectory $backendDir `
    -PassThru

# Start Vite frontend
$frontendProc = Start-Process -FilePath "pnpm.cmd" `
    -ArgumentList "exec", "vite", "--host", "127.0.0.1", "--port", "5179" `
    -WorkingDirectory $frontendDir `
    -PassThru

Write-Host "后端 API: http://127.0.0.1:8000/api/health" -ForegroundColor Green
Write-Host "前端界面: http://127.0.0.1:5179" -ForegroundColor Green
Write-Host "按 Ctrl+C 同时停止前后端..." -ForegroundColor Yellow

if (-not $NoBrowser) {
    Start-Sleep -Seconds 2
    Start-Process "http://127.0.0.1:5179"
}

try {
    Wait-Process -Id $backendProc.Id, $frontendProc.Id
} finally {
    foreach ($p in @($backendProc, $frontendProc)) {
        if ($p -and -not $p.HasExited) {
            Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue
        }
    }
    Write-Host "已清理前后端进程。" -ForegroundColor DarkGray
}
