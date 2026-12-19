@echo off
setlocal
cd /d "%~dp0..\rts_v1_pack"
if errorlevel 1 goto sem_projeto
where npm >nul 2>nul
if errorlevel 1 goto sem_node
if not exist node_modules\vite-plugin-pwa (
  echo Instalando dependencias, so na primeira vez...
  call npm ci
  if errorlevel 1 goto fim
)
set "HORAS=6"
set /p "HORAS=Quantas horas de treino? [Enter = 6] "
set "HORAS=%HORAS:,=.%"
set "SAIDA=%~dp0resultados-ia-07"
rem Parte da campea do treino anterior; sem ela, da campea embutida no jogo.
set "LIGA=embutida"
if exist "%~dp0resultados-ia-06\campea.json" set "LIGA=%~dp0resultados-ia-06\campea.json"
if "%LIGA%"=="embutida" (
  echo Nao achei resultados-ia-06\campea.json: parto da campea embutida no jogo.
) else (
  echo Partindo da campea de resultados-ia-06.
)
rem Abre o relatorio alguns segundos depois do inicio.
start "" /min cmd /c "timeout /t 15 >nul & if exist "%SAIDA%\relatorio.html" start "" "%SAIDA%\relatorio.html""
rem Ao fim de cada geracao a campea e copiada para public\ia-02.json (o jogo a le em ?ia=ia02).
call npm run train -- --ia02 "--hours=%HORAS%" "--out=%SAIDA%" "--inicio=%LIGA%" "--game-copy=public/ia-02.json"
goto fim
:sem_projeto
echo Nao achei a pasta rts_v1_pack ao lado desta pasta.
goto fim
:sem_node
echo Node.js nao encontrado. Instale em https://nodejs.org
:fim
echo.
pause
