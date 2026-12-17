#Requires -Version 5.1
[CmdletBinding()]
param(
    [string]$InstallDirectory = (Join-Path (Get-Location).Path 'attendly'),
    [string]$WeightsZip,
    [switch]$QuickTunnel
)

$ErrorActionPreference = 'Stop'
$composeUrl = 'https://github.com/devpratyushh/attendly-attendance/releases/download/attendly-tunnel-lab-20261125/attendly-compose.yaml'
$composeHash = '06951a018b8f92e7a2e67872e67f4375e0bc318026a45800e5dcebc214eaee83'
$weightsUrl = 'https://github.com/deepinsight/insightface/releases/download/model-zoo/buffalo_l.zip'
$weightsHash = '80ffe37d8a5940d59a7384c201a2a38d4741f2f3c51eef46ebb28218a7b0ca2f'
if ($QuickTunnel -and -not $PSBoundParameters.ContainsKey('InstallDirectory')) {
    $InstallDirectory = Join-Path (Get-Location).Path 'attendly-quick'
}
$envMarker = '# Attendly setup'
$requiredModels = @('det_10g.onnx', 'w600k_r50.onnx', '1k3d68.onnx')

function Invoke-DockerCommand {
    & docker @args
    if ($LASTEXITCODE -ne 0) {
        throw "Docker exited with code $LASTEXITCODE. Check the output and rerun this script."
    }
}

function Read-PrivateValue([string]$Prompt) {
    $secureValue = Read-Host $Prompt -AsSecureString
    $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureValue)
    try {
        [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
    } finally {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
        $secureValue.Dispose()
    }
}

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    throw 'Install Docker and start it in Linux container mode first.'
}
$engine = Invoke-DockerCommand info --format '{{.OSType}}/{{.Architecture}}'
if ($engine -notin @('linux/x86_64', 'linux/amd64')) {
    throw "This release requires a Linux x64 Docker engine. Docker reported: $engine"
}
Invoke-DockerCommand compose version

$installPath = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($InstallDirectory)
$composePath = Join-Path $installPath 'compose.yaml'
$envPath = Join-Path $installPath '.env'
if ($QuickTunnel) {
    $envPath = Join-Path $installPath '.env.quick'
}
$modelPath = Join-Path $installPath 'model-store/models/buffalo_l'
[void][IO.Directory]::CreateDirectory($installPath)
[void][IO.Directory]::CreateDirectory($modelPath)

if (-not (Test-Path -LiteralPath $composePath)) {
    $download = [IO.Path]::GetTempFileName()
    try {
        Invoke-WebRequest -UseBasicParsing -Uri $composeUrl -OutFile $download
        if ((Get-FileHash -LiteralPath $download -Algorithm SHA256).Hash -ne $composeHash) {
            throw 'The downloaded Compose file failed its SHA-256 check.'
        }
        Copy-Item -LiteralPath $download -Destination $composePath
    } finally {
        Remove-Item -LiteralPath $download -ErrorAction SilentlyContinue
    }
}
if ((Get-FileHash -LiteralPath $composePath -Algorithm SHA256).Hash -ne $composeHash) {
    throw "A different Compose file already exists at $composePath. Use a new install directory for this release."
}

$missingModels = @($requiredModels | Where-Object {
    $file = Get-Item -LiteralPath (Join-Path $modelPath $_) -ErrorAction SilentlyContinue
    -not $file -or $file.Length -eq 0
})
if ($missingModels.Count -gt 0) {
    $downloadedWeights = $null
    $archive = $null
    try {
        if (-not $WeightsZip) {
            $bundledWeights = Join-Path $PSScriptRoot 'buffalo_l.zip'
            if (Test-Path -LiteralPath $bundledWeights -PathType Leaf) {
                $WeightsZip = $bundledWeights
            } else {
                $downloadedWeights = [IO.Path]::GetTempFileName()
                Write-Host 'Downloading the InsightFace buffalo_l model pack (275 MiB).'
                Invoke-WebRequest -UseBasicParsing -Uri $weightsUrl -OutFile $downloadedWeights
                if ((Get-FileHash -LiteralPath $downloadedWeights -Algorithm SHA256).Hash -ne $weightsHash) {
                    throw 'The downloaded model pack failed its SHA-256 check.'
                }
                $WeightsZip = $downloadedWeights
            }
        }
        if (-not (Test-Path -LiteralPath $WeightsZip -PathType Leaf)) {
            throw 'The weights ZIP could not be found.'
        }
        Add-Type -AssemblyName System.IO.Compression.FileSystem
        $archive = [IO.Compression.ZipFile]::OpenRead((Resolve-Path -LiteralPath $WeightsZip).ProviderPath)
        $entries = foreach ($model in $missingModels) {
            $matches = @($archive.Entries | Where-Object {
                [IO.Path]::GetFileName($_.FullName.Replace('\', '/')) -ceq $model
            })
            if ($matches.Count -ne 1 -or $matches[0].Length -le 0) {
                throw "The weights ZIP must contain one nonempty $model."
            }
            $matches[0]
        }
        foreach ($entry in $entries) {
            $name = [IO.Path]::GetFileName($entry.FullName.Replace('\', '/'))
            $temporaryModel = Join-Path $modelPath ([Guid]::NewGuid().ToString())
            try {
                [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $temporaryModel, $false)
                $targetModel = Join-Path $modelPath $name
                Move-Item -LiteralPath $temporaryModel -Destination $targetModel -Force
            } finally {
                if (Test-Path -LiteralPath $temporaryModel) {
                    Remove-Item -LiteralPath $temporaryModel
                }
            }
        }
    } finally {
        if ($archive) {
            $archive.Dispose()
        }
        if ($downloadedWeights) {
            Remove-Item -LiteralPath $downloadedWeights -ErrorAction SilentlyContinue
        }
    }
}

if (-not (Test-Path -LiteralPath $envPath)) {
    if ($QuickTunnel) {
        $publicHostname = 'localhost'
        $token = 'quick-tunnel-placeholder'
    } else {
        $publicHostname = (Read-Host 'Public hostname from Cloudflare, without https://').Trim().ToLowerInvariant()
        if ($publicHostname -notmatch '^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$') {
            throw 'Enter a DNS hostname such as attendly.example.edu.'
        }
        $token = (Read-PrivateValue 'Cloudflare named tunnel token').Trim()
        if ($token -notmatch '^[A-Za-z0-9+/_=-]+$') {
            throw 'Enter only the Cloudflare tunnel token.'
        }
    }
    $password = Read-PrivateValue 'First admin password (16-200 characters, no apostrophes or backslashes)'
    if ($password.Length -lt 16 -or $password.Length -gt 200 -or
        -not $password.Trim() -or $password -match "['\\\r\n\x00]") {
        throw 'Enter a password of 16-200 characters without apostrophes, backslashes, or line breaks.'
    }

    [void](New-Item -ItemType File -Path $envPath)
    if ([Environment]::OSVersion.Platform -ne [PlatformID]::Win32NT) {
        & chmod 600 $envPath
        if ($LASTEXITCODE -ne 0) { throw "Could not restrict access to $envPath." }
    }
    [IO.File]::WriteAllLines($envPath, @(
        $envMarker
        "ATTENDLY_DOMAIN=$publicHostname"
        "TUNNEL_TOKEN='$token'"
        'ATTENDLY_MODEL_STORE=./model-store'
        "ADMIN_PASSWORD='$password'"
    ))
    $password = $null
    $token = $null
}

$composeArgs = @('compose', '--project-directory', $installPath, '--env-file', $envPath, '-f', $composePath)
if ($QuickTunnel) {
    $quickPath = Join-Path $installPath 'compose.quick.yaml'
    [IO.File]::WriteAllText($quickPath, @'
services:
  web:
    environment:
      ATTENDLY_DOMAIN: ":80"
    healthcheck:
      test: ["CMD", "wget", "-q", "-O", "/dev/null", "http://127.0.0.1/api/healthz"]
  tunnel:
    environment:
      TUNNEL_TOKEN: ""
    command: ["tunnel", "--no-autoupdate", "--url", "http://web:80"]
'@)
    $composeArgs += @('-p', 'attendly-quick', '-f', $quickPath)
}
Invoke-DockerCommand @composeArgs up -d --wait --wait-timeout 240

# An existing .env can be reused when rerunning setup or restoring a host.
$settings = [IO.File]::ReadAllLines($envPath)
if ($settings[0] -eq $envMarker -and $settings -match '^ADMIN_PASSWORD=.+') {
    $settings = @($settings | Where-Object { $_ -notmatch '^ADMIN_PASSWORD=' })
    [IO.File]::WriteAllLines($envPath, [string[]]$settings)
    Invoke-DockerCommand @composeArgs up -d --wait --wait-timeout 240
}

$hostUrl = $null
if ($QuickTunnel) {
    $deadline = [DateTime]::UtcNow.AddSeconds(40)
    do {
        $logs = Invoke-DockerCommand @composeArgs logs --no-color --tail 100 tunnel
        $urls = [regex]::Matches(($logs -join "`n"), 'https://[a-z0-9-]+\.trycloudflare\.com')
        if ($urls.Count -gt 0) {
            $hostUrl = $urls[$urls.Count - 1].Value
            break
        }
        Start-Sleep -Seconds 2
    } while ([DateTime]::UtcNow -lt $deadline)
    if (-not $hostUrl) {
        $logs | Write-Host
        throw 'Cloudflare did not return a temporary URL. Check the tunnel logs and lab network, then rerun setup.'
    }
    Write-Host "Temporary Attendly URL: $hostUrl"
} else {
    $domainSetting = $settings | Where-Object { $_ -match '^ATTENDLY_DOMAIN=[a-zA-Z0-9.-]+$' } | Select-Object -First 1
    if ($domainSetting) {
        $hostUrl = 'https://' + $domainSetting.Substring('ATTENDLY_DOMAIN='.Length)
    }
}
if ($hostUrl) {
    try {
        $health = Invoke-RestMethod -Uri "$hostUrl/api/healthz" -TimeoutSec 12
        if ($health.status -ne 'ok') { throw 'Unexpected response from the health endpoint.' }
        Write-Host "Attendly is reachable at $hostUrl. Sign in as admin on a fresh install."
    } catch {
        Write-Warning "Attendly started locally. The public URL did not respond as expected. Check $hostUrl/api/healthz."
    }
} else {
    Write-Host 'Attendly started locally. Check /api/healthz at the hostname in your .env.'
}
