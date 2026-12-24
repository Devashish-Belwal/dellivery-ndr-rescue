param([switch]$ResetToken)
$ErrorActionPreference = "Stop"
$name = if ($ResetToken) { "RESET_TOKEN" } else { "DESK_SECRET" }
$entry = Get-Content -LiteralPath (Join-Path $PSScriptRoot "../.env") |
    Where-Object { $_.StartsWith("$name=") } | Select-Object -Last 1
if (!$entry) { throw "No local $name configured" }
$value = $entry.Substring($name.Length + 1).Trim()
if (!$value) { throw "Empty $name" }
Set-Clipboard -Value $value
Write-Output "$name copied. Paste into the private desk form and clear your clipboard afterward."
