# Gera o app desktop em .zip e publica em public/downloads para o botão "Instalar aplicativo".
# Uso (na pasta desktop):  .\gerar-instalador.ps1
# Instalador .exe (NSIS), em máquinas sem bloqueio de instaladores:  npm run dist:instalador
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

# garante o Node no PATH mesmo em terminais abertos antes da instalação
$env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
$env:CSC_IDENTITY_AUTO_DISCOVERY = 'false'

# limpa o conteúdo (não a pasta, que pode estar aberta no Explorer ou num terminal)
if (Test-Path dist) { Get-ChildItem dist | Remove-Item -Recurse -Force }
npm run dist
if ($LASTEXITCODE -ne 0) { throw "Falha ao gerar o instalador (codigo $LASTEXITCODE)" }

$destino = Join-Path $PSScriptRoot '..\public\downloads'
New-Item -ItemType Directory -Force $destino | Out-Null
Copy-Item dist\FutureChat-Windows.zip $destino -Force
Write-Host ''
Write-Host 'App pronto: desktop\dist\FutureChat-Windows.zip (copiado para public\downloads)' -ForegroundColor Green
