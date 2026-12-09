@echo off
setlocal
cd /d "%~dp0"
title GURPS Easy

where node >nul 2>&1
if errorlevel 1 (
  echo Node.js 24.15.0 or newer is required. Install Node.js, then run this file again.
  pause
  exit /b 1
)

node -e "const [major, minor] = process.versions.node.split('.').map(Number); if (major < 24 || (major === 24 && minor < 15)) process.exit(1)"
if errorlevel 1 (
  echo This project requires Node.js 24.15.0 or newer. Current version:
  node --version
  pause
  exit /b 1
)

echo Starting GURPS Easy. The server will print its localhost and home network addresses below.
node server\index.js
if errorlevel 1 echo The server stopped because of an error.
pause
