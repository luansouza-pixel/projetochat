@echo off
chcp 65001 >nul
title FutureChat
rem ===========================================================================
rem  Sobe o banco local e o painel do FutureChat em janelas próprias, sem
rem  depender do Claude. Duplo clique para iniciar. O que já estiver rodando
rem  não é iniciado de novo: nesse caso só abre o painel no navegador.
rem  Para parar: Ctrl+C nas duas janelas minimizadas (banco e painel).
rem ===========================================================================
cd /d "%~dp0"

set "NODE_DIR=C:\Program Files\nodejs"
if not exist "%NODE_DIR%\node.exe" goto sem_node
set "PATH=%NODE_DIR%;%PATH%"

call :porta_ativa 5433
if not errorlevel 1 goto banco_rodando
echo Iniciando o banco de dados...
start "FutureChat - banco" /min cmd /k npm run db:local
call :esperar_porta 5433 60
if errorlevel 1 goto falhou_banco
goto painel

:banco_rodando
echo O banco de dados já está rodando.

:painel
call :porta_ativa 3000
if not errorlevel 1 goto painel_rodando
echo Iniciando o painel (a primeira abertura pode levar alguns segundos)...
start "FutureChat - painel" /min cmd /k npm run dev
call :esperar_porta 3000 120
if errorlevel 1 goto falhou_painel
goto abrir

:painel_rodando
echo O painel já está rodando.

:abrir
echo Abrindo http://localhost:3000 ...
start "" "http://localhost:3000"
echo.
echo Pronto. Deixe abertas as duas janelas minimizadas na barra de tarefas
echo (banco e painel). Para parar, use Ctrl+C em cada uma delas.
timeout /t 10 >nul
exit /b 0

:sem_node
echo Não encontrei o Node.js em "%NODE_DIR%".
echo Instale o Node.js ou ajuste a linha NODE_DIR deste arquivo.
pause
exit /b 1

:falhou_banco
echo O banco de dados não respondeu em 60 segundos. Veja a janela do banco na barra de tarefas.
pause
exit /b 1

:falhou_painel
echo O painel não respondeu em 2 minutos. Veja a janela do painel na barra de tarefas.
pause
exit /b 1

rem Há um programa ouvindo na porta %1? (errorlevel 0 = sim)
:porta_ativa
powershell -NoProfile -Command "if ([Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners().Port -contains %1) { exit 0 } else { exit 1 }"
exit /b %errorlevel%

rem Espera até %2 segundos alguém ouvir na porta %1 (errorlevel 0 = respondeu)
:esperar_porta
powershell -NoProfile -Command "$ip = [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties(); $fim = (Get-Date).AddSeconds(%2); while ((Get-Date) -lt $fim) { if ($ip.GetActiveTcpListeners().Port -contains %1) { exit 0 }; Start-Sleep -Milliseconds 500 }; exit 1"
exit /b %errorlevel%
