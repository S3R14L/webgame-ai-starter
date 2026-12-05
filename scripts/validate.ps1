<#
.SYNOPSIS
  Project validation: JS syntax, local references, and shipped bundle size.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts/validate.ps1
  pwsh scripts/validate.ps1 -WarnKB 4096 -MaxKB 8192

.NOTES
  Works on Windows PowerShell 5.1 and PowerShell 7+. Exit code 1 on failure.
#>
param(
  [int]$WarnKB = 5120,
  [int]$MaxKB = 20480
)

$ErrorActionPreference = 'Continue'
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

# Files and folders that are uploaded to a portal.
$ShipPaths = @('index.html', 'src', 'assets')

$script:errors = 0
$script:warnings = 0

function Write-Ok([string]$msg) { Write-Host '  OK    ' -ForegroundColor Green -NoNewline; Write-Host $msg }
function Write-Warn([string]$msg) { Write-Host '  WARN  ' -ForegroundColor Yellow -NoNewline; Write-Host $msg; $script:warnings++ }
function Write-Fail([string]$msg) { Write-Host '  FAIL  ' -ForegroundColor Red -NoNewline; Write-Host $msg; $script:errors++ }

function Test-External([string]$ref) {
  return ($ref -eq '') -or ($ref -match '^(https?:|//|data:|mailto:|tel:|javascript:|#)')
}

function Get-RelativePath([string]$full) {
  return $full.Substring($Root.Length).TrimStart('\', '/') -replace '\\', '/'
}

$jsFiles = @()
foreach ($dir in @('src', 'scripts')) {
  if (Test-Path $dir) {
    $jsFiles += Get-ChildItem -Path $dir -Recurse -File | Where-Object { $_.Extension -in '.js', '.mjs' }
  }
}

# ---------------------------------------------------------------------------
Write-Host '[1/3] JavaScript syntax' -ForegroundColor White
$node = Get-Command node -ErrorAction SilentlyContinue
if ($node) {
  $checked = 0
  foreach ($file in $jsFiles) {
    $out = & node --check $file.FullName 2>&1 | Out-String
    if ($LASTEXITCODE -eq 0) {
      $checked++
    } else {
      Write-Fail (Get-RelativePath $file.FullName)
      Write-Host ($out.Trim() -replace '(?m)^', '        ')
    }
  }
  $version = (& node --version)
  Write-Ok "$checked file(s) parsed with node $version"
} else {
  Write-Warn 'node not found: syntax check skipped (install Node.js 18+ to enable)'
}

# ---------------------------------------------------------------------------
Write-Host '[2/3] Local references' -ForegroundColor White
$errorsBefore = $script:errors
$refs = 0
foreach ($html in Get-ChildItem -Path $Root -Filter '*.html' -File) {
  $content = Get-Content -Raw -Path $html.FullName
  foreach ($m in [regex]::Matches($content, '(?:src|href)="([^"]*)"')) {
    $ref = $m.Groups[1].Value
    if (Test-External $ref) { continue }
    $refs++
    $path = ($ref -split '[?#]')[0]
    if (-not (Test-Path (Join-Path $Root $path))) { Write-Fail "$($html.Name) -> $ref (missing)" }
  }
}

$importPattern = '(?:from|import)\s*\(?\s*[''"](\.{1,2}/[^''"]+)[''"]'
foreach ($file in $jsFiles | Where-Object { $_.FullName -like "*\src\*" -or $_.FullName -like '*/src/*' }) {
  $content = Get-Content -Raw -Path $file.FullName
  if (-not $content) { continue }
  foreach ($m in [regex]::Matches($content, $importPattern)) {
    $spec = $m.Groups[1].Value
    $refs++
    if (-not (Test-Path (Join-Path $file.DirectoryName $spec))) {
      Write-Fail "$(Get-RelativePath $file.FullName) -> $spec (missing import)"
    }
  }
}
if ($script:errors -eq $errorsBefore) { Write-Ok "$refs local reference(s) resolved" }

# ---------------------------------------------------------------------------
Write-Host '[3/3] Bundle size' -ForegroundColor White
$existing = @($ShipPaths | Where-Object { Test-Path $_ })
$shipFiles = @()
foreach ($p in $existing) {
  $item = Get-Item $p
  if ($item.PSIsContainer) { $shipFiles += Get-ChildItem -Path $p -Recurse -File } else { $shipFiles += $item }
}
$bytes = ($shipFiles | Measure-Object -Property Length -Sum).Sum
if (-not $bytes) { $bytes = 0 }
$kb = [math]::Ceiling($bytes / 1024)
$summary = "$kb KB in $($shipFiles.Count) file(s) [$($existing -join ' ')]"
if ($kb -gt $MaxKB) {
  Write-Fail "$summary exceeds MaxKB=$MaxKB"
} elseif ($kb -gt $WarnKB) {
  Write-Warn "$summary exceeds WarnKB=$WarnKB"
} else {
  Write-Ok "$summary (warn > $WarnKB KB, fail > $MaxKB KB)"
}

# ---------------------------------------------------------------------------
Write-Host ''
if ($script:errors -gt 0) {
  Write-Host "Validation failed: $($script:errors) error(s), $($script:warnings) warning(s)" -ForegroundColor Red
  exit 1
}
Write-Host "Validation passed ($($script:warnings) warning(s))" -ForegroundColor Green
exit 0
