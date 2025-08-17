@echo off
title БОТЯРА №34 - Автоперезапуск
echo ========================================
echo         БОТЯРА №34 - БОТ
echo ========================================
echo.
echo Бот будет автоматически перезапускаться при ошибках
echo Для остановки нажмите Ctrl+C
echo.

:start
echo [%date% %time%] Запускаю бота...
node Bot.js
echo.
echo [%date% %time%] Бот завершил работу
echo [%date% %time%] Перезапуск через 5 секунд...
timeout /t 5 /nobreak >nul
echo.
goto start
