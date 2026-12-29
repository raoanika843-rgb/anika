param(
  [ValidateSet("auto", "fast", "telugu", "pro")]
  [string]$Profile = "auto"
)

$ErrorActionPreference = "Stop"

Write-Host "=== Anika Local LLM Setup (Zero API Key) ===" -ForegroundColor Green

$os = Get-CimInstance Win32_OperatingSystem
$ramGB = [math]::Round($os.TotalVisibleMemorySize / 1MB, 1)
$gpu = (Get-CimInstance Win32_VideoController | Select-Object -First 1 -ExpandProperty Name)
Write-Host "Detected RAM: ${ramGB} GB | GPU: ${gpu}"

function Test-JsonEndpoint([string]$Url) {
  try {
    return Invoke-RestMethod -Uri $Url -Method Get -TimeoutSec 2
  } catch {
    return $null
  }
}

# Configure Ollama for concurrent screen + background agent execution
[Environment]::SetEnvironmentVariable("OLLAMA_NUM_PARALLEL", "4", "User")
[Environment]::SetEnvironmentVariable("OLLAMA_MAX_LOADED_MODELS", "2", "User")
[Environment]::SetEnvironmentVariable("OLLAMA_KEEP_ALIVE", "15m", "User")
Write-Host "Set OLLAMA_NUM_PARALLEL=4, OLLAMA_MAX_LOADED_MODELS=2, OLLAMA_KEEP_ALIVE=15m" -ForegroundColor Cyan

# Check if Inkling is already running locally on Ollama / LM Studio / llama-server
$foundInkling = $null
$ollamaTags = Test-JsonEndpoint "http://127.0.0.1:11434/api/tags"
if ($ollamaTags -and $ollamaTags.models) {
  $match = $ollamaTags.models | Where-Object { $_.name -match "inkling" } | Select-Object -First 1
  if ($match) {
    $foundInkling = @{ Provider = "Ollama"; Url = "http://127.0.0.1:11434/v1"; Model = $match.name }
  }
}
if (-not $foundInkling) {
  foreach ($origin in @("http://127.0.0.1:1234", "http://127.0.0.1:8080")) {
    $list = Test-JsonEndpoint "$origin/v1/models"
    if ($list -and $list.data) {
      $match = $list.data | Where-Object { $_.id -match "inkling" } | Select-Object -First 1
      if ($match) {
        $foundInkling = @{ Provider = "Local OpenAI-compatible"; Url = "$origin/v1"; Model = $match.id }
        break
      }
    }
  }
}

if ($foundInkling -and $Profile -eq "auto") {
  Write-Host ""
  Write-Host "Local Inkling detected!" -ForegroundColor Green
  Write-Host "  Server : $($foundInkling.Provider)"
  Write-Host "  URL    : $($foundInkling.Url)"
  Write-Host "  Model  : $($foundInkling.Model)"
  Write-Host ""
  Write-Host "In Anika: Settings -> Your AI -> Ollama (or Custom API -> $($foundInkling.Url))" -ForegroundColor Yellow
  Write-Host "No extra model download required. Restart Ollama once if it was already open."
  exit 0
}

# Install Ollama if not available
if (-not (Get-Command ollama -ErrorAction SilentlyContinue)) {
  Write-Host "Installing Ollama via winget..." -ForegroundColor Cyan
  winget install -e --id Ollama.Ollama --accept-package-agreements --accept-source-agreements
  $env:Path = [Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [Environment]::GetEnvironmentVariable("Path", "User")
}

if ($Profile -eq "auto") {
  if ($ramGB -le 10) {
    $Profile = "fast"
  } elseif ($ramGB -le 20) {
    $Profile = "telugu"
  } else {
    $Profile = "pro"
  }
}

Write-Host "Using profile: $Profile" -ForegroundColor Cyan

switch ($Profile) {
  "fast" {
    Write-Host "Pulling ultra-light vision model qwen3-vl:2b-instruct (~1.9 GB)..."
    ollama pull qwen3-vl:2b-instruct
    $recommended = "qwen3-vl:2b-instruct"
  }
  "telugu" {
    Write-Host "Pulling Telugu+English multimodal model gemma3:4b (~3.3 GB) and qwen3-vl:2b-instruct (~1.9 GB)..."
    ollama pull gemma3:4b
    ollama pull qwen3-vl:2b-instruct
    $recommended = "gemma3:4b (Telugu/English + vision) or qwen3-vl:2b-instruct (fastest)"
  }
  "pro" {
    Write-Host "Pulling gemma3:12b (~8.1 GB) and qwen3-vl:4b-instruct..."
    ollama pull gemma3:12b
    ollama pull qwen3-vl:4b-instruct
    $recommended = "gemma3:12b / qwen3-vl:4b-instruct (or your local Inkling 2 Mini)"
  }
}

$check = Test-JsonEndpoint "http://127.0.0.1:11434/api/tags"
if ($check) {
  Write-Host ""
  Write-Host "Ollama is ready at http://127.0.0.1:11434" -ForegroundColor Green
  Write-Host "In Anika: Settings -> Your AI -> Ollama -> Select: $recommended" -ForegroundColor Yellow
} else {
  Write-Host ""
  Write-Host "Models pulled. Start the Ollama desktop app, then pick Ollama in Anika Settings." -ForegroundColor Yellow
}
