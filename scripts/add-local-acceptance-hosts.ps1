#Requires -RunAsAdministrator
<#
.SYNOPSIS
  Maps local acceptance school hosts to loopback (Windows system DNS does not resolve *.localhost).
.NOTES
  Synthetic Target A only. Run elevated once per machine.
#>
$ErrorActionPreference = 'Stop'
$path = Join-Path $env:SystemRoot 'System32\drivers\etc\hosts'
$entries = @(
  '127.0.0.1 accept-a.lab.localhost',
  '127.0.0.1 accept-b.lab.localhost'
)
$existing = Get-Content -Path $path
$added = @()
foreach ($line in $entries) {
  if ($existing -notcontains $line) {
    Add-Content -Path $path -Value $line
    $added += $line
  }
}
ipconfig /flushdns | Out-Null
Write-Output (@{
  ok = $true
  hostsFile = $path
  added = $added
  alreadyPresent = @($entries | Where-Object { $existing -contains $_ })
} | ConvertTo-Json -Compress)
