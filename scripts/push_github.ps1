# Push Axis & Allies Tactical Advisor to https://github.com/ingvartrade/axis-allies.git
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
    Write-Host "Git not found. Installing Git via winget..." -ForegroundColor Yellow
    winget install --id Git.Git -e --source winget
    Write-Host "Please reopen PowerShell and run .\scripts\push_github.ps1 again." -ForegroundColor Cyan
    exit 1
}

if (-not (Test-Path ".git")) {
    git init -b main
}

git add .
git commit -m "feat: Axis & Allies Tactical Advisor (1941 & 1942 maps, Cartographic Staff UI, Monte Carlo + 2-ply advisor)"

if (-not (git remote | Select-String -Pattern "^origin$")) {
    git remote add origin https://github.com/ingvartrade/axis-allies.git
} else {
    git remote set-url origin https://github.com/ingvartrade/axis-allies.git
}

git push -u origin main
Write-Host "Successfully pushed to https://github.com/ingvartrade/axis-allies.git" -ForegroundColor Green
