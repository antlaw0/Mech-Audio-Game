@echo off
setlocal DisableDelayedExpansion
cd /d "%~dp0" || exit /b 1
if not exist "AGENTS.md" (
  echo ERROR: Project AGENTS.md not found.
  pause
  exit /b 1
)
if not exist "%USERPROFILE%\.config\opencode\AGENTS.md" (
  echo ERROR: Global AGENTS.md not found.
  pause
  exit /b 1
)
where opencode >nul 2>&1 || (
  echo ERROR: OpenCode is not on PATH.
  pause
  exit /b 1
)
echo Qwen local coding agent - %CD%
echo Global and project instruction files found.
echo Build agent can edit project files. Type exit to quit.
:prompt
set "QWEN_TASK="
set /p "QWEN_TASK=Qwen task: "
if not defined QWEN_TASK goto prompt
powershell -NoProfile -Command "if ($env:QWEN_TASK -eq 'exit') { exit 0 } else { exit 1 }"
if not errorlevel 1 exit /b 0
powershell -NoProfile -Command "& opencode run --agent build --model ollama/qwen3-coder:30b -- $env:QWEN_TASK; exit $LASTEXITCODE"
if errorlevel 1 echo OpenCode returned an error.
goto prompt
