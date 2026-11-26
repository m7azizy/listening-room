# Fetch new stories, sync them with the audio, translate them, rebuild the data and publish.
# Usage (from the project folder):  .\tools\update.ps1            -> keeps the newest 100 + any already collected
#                                  .\tools\update.ps1 -Limit 200
param([int]$Limit = 100, [switch]$NoPush)
$ErrorActionPreference = 'Stop'
$env:PYTHONIOENCODING = 'utf-8'
Set-Location (Split-Path $PSScriptRoot -Parent)

python tools/scrape.py --limit $Limit
python -W ignore tools/align.py
python -W ignore tools/translate.py
python tools/build.py

if (-not $NoPush) {
  git add -A
  git commit -m "Update stories"
  git push
  Write-Host "Published. The site updates in about a minute."
}
