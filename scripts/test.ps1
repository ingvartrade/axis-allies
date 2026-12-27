# Axis & Allies Tactical Advisor — Unified Test Runner
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot

Write-Host "==> 1. Running Web Unit Tests (Vitest)..." -ForegroundColor Cyan
Set-Location "$root\web"
& npm.cmd test
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "==> 2. Building Web Production Bundle (tsc + vite build)..." -ForegroundColor Cyan
& npm.cmd run build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "==> 3. Checking Colab Worker CLI (Python)..." -ForegroundColor Cyan
Set-Location $root
& python colab_worker\worker.py --help | Out-Null
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

if (Get-Command cargo -ErrorAction SilentlyContinue) {
    Write-Host "==> 4. Running Rust Engine Tests (cargo test)..." -ForegroundColor Green
    Set-Location "$root\engine"
    & cargo test
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
} else {
    Write-Host "==> 4. Skipping cargo test (rustc/cargo not installed on this machine)." -ForegroundColor Yellow
}

Write-Host "ALL CHECKS PASSED!" -ForegroundColor Green
