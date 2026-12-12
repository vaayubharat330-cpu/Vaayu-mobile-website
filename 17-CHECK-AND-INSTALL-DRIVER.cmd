@echo off
REM Checks the mobile app (flutter analyze + all tests), then rebuilds the driver app (Vaayu Partner) for the virtual phone,
REM installs it and opens it. Logs: scratch\claude_transfer\flutter-*.log, progress in flutter-steps.log
setlocal
set ROOT=%~dp0
set L=%ROOT%scratch\claude_transfer
set FLUTTER=C:\Users\suraj\flutter\bin\flutter.bat
set ADB=%LOCALAPPDATA%\Android\Sdk\platform-tools\adb.exe
set OUT=%L%\apk-emulator
echo [%time%] analyze >"%L%\flutter-steps.log"
cd /d "%ROOT%apps\mobile"
call "%FLUTTER%" analyze >"%L%\flutter-analyze.log" 2>&1
echo EXIT %ERRORLEVEL%>>"%L%\flutter-analyze.log"
echo [%time%] test >>"%L%\flutter-steps.log"
call "%FLUTTER%" test >"%L%\flutter-test.log" 2>&1
echo EXIT %ERRORLEVEL%>>"%L%\flutter-test.log"
echo [%time%] build driver >>"%L%\flutter-steps.log"
set DEFINES=--dart-define=VAAYU_ENV=staging --dart-define=VAAYU_API_BASE_URL=http://10.0.2.2:4000 --dart-define=VAAYU_WS_BASE_URL=ws://10.0.2.2:4000/ws
call "%FLUTTER%" build apk --release --flavor driver -t lib/main_driver.dart %DEFINES% -P vaayu.allowCleartext=true >"%L%\flutter-build.log" 2>&1
set BUILDERR=%ERRORLEVEL%
echo EXIT %BUILDERR%>>"%L%\flutter-build.log"
if not "%BUILDERR%"=="0" (echo [%time%] BUILD FAILED - not installing >>"%L%\flutter-steps.log" & exit /b 1)
copy /y "build\app\outputs\flutter-apk\app-driver-release.apk" "%OUT%\Vaayu-Partner-emulator.apk" >nul
echo [%time%] install >>"%L%\flutter-steps.log"
"%ADB%" -s emulator-5556 install -r "%OUT%\Vaayu-Partner-emulator.apk" >>"%L%\flutter-steps.log" 2>&1
"%ADB%" -s emulator-5556 shell am force-stop in.vaayu.partner
"%ADB%" -s emulator-5556 shell monkey -p in.vaayu.partner -c android.intent.category.LAUNCHER 1 >nul 2>&1
echo [%time%] DONE >>"%L%\flutter-steps.log"
