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
if not exist "%~dp0resultados-ia-03\campea.json" (
  echo Nao achei resultados-ia-03\campea.json: a nova IA parte da campea do treino anterior, em resultados-ia-03.
  goto fim
)
set "HORAS=2"
set /p "HORAS=Quantas horas de treino? [Enter = 2] "
set "HORAS=%HORAS:,=.%"
set "LIGA=%~dp0resultados-ia-03\campea.json"
set "SAIDA=%~dp0resultados-ia-04"
rem Abre o relatorio alguns segundos depois do inicio.
start "" /min cmd /c "timeout /t 15 >nul & if exist "%SAIDA%\relatorio.html" start "" "%SAIDA%\relatorio.html""
call npm run train -- --ia02 "--hours=%HORAS%" "--out=%SAIDA%" "--inicio=%LIGA%"
goto fim
:sem_projeto
echo Nao achei a pasta rts_v1_pack ao lado desta pasta.
goto fim
:sem_node
echo Node.js nao encontrado. Instale em https://nodejs.org
:fim
echo.
pause
