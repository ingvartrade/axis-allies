# Axis & Allies Tactical Advisor — Local Dev Launcher
$root = Split-Path -Parent $PSScriptRoot
Write-Host "Starting Web Client (Vite)..." -ForegroundColor Cyan
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$root\web'; npm.cmd run dev"

if (Get-Command cargo -ErrorAction SilentlyContinue) {
    Write-Host "Starting Rust Rayon Engine on http://localhost:8787..." -ForegroundColor Green
    Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$root\engine'; cargo run --release"
} else {
    Write-Host "Cargo not found on PATH — Web Client will automatically use the built-in JS engine fallback." -ForegroundColor Yellow
}
