$ErrorActionPreference="Stop"
$entry=Get-Content -LiteralPath (Join-Path $PSScriptRoot "../.env") | Where-Object {$_ -match "^DESK_SECRET="} | Select-Object -Last 1
if(!$entry){throw "No local desk password configured"}
Set-Clipboard -Value ($entry.Substring(12).Trim())
Write-Output "Operator password copied. Paste into the local sign-in form and clear your clipboard afterward."
