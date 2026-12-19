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
if not exist public\ia-02.json echo Nao achei public\ia-02.json: o jogo usa a campea embutida (rode TREINAR_IA07.bat para ter a sua).
echo O jogo abre no navegador, contra a IA 0.2 (dificuldade Implacavel). Feche esta janela para encerrar.
set RTS_GRAVAR=1
echo Suas partidas ficam gravadas na pasta gravacoes, so neste computador.
call npm run dev -- --open "/?ia=ia02"
goto fim
:sem_projeto
echo Nao achei a pasta rts_v1_pack ao lado desta pasta.
goto fim
:sem_node
echo Node.js nao encontrado. Instale em https://nodejs.org
:fim
echo.
pause
