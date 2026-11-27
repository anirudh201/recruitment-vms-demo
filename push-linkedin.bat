@echo off
rem Reads DM&I's LinkedIn follower count on this PC and sends it to the hosted VMS.
rem Run daily by the Windows task "VMS LinkedIn followers". Log: backend\linkedin-push.log
cd /d "%~dp0backend"
echo %date% %time% >> linkedin-push.log
.venv\Scripts\python.exe -m app.push_linkedin >> linkedin-push.log 2>&1
