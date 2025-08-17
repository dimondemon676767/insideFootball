# БОТЯРА №34 - Автоперезапуск PowerShell
Write-Host "========================================" -ForegroundColor Cyan
Write-Host "         БОТЯРА №34 - БОТ" -ForegroundColor Yellow
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""
Write-Host "Бот будет автоматически перезапускаться при ошибках" -ForegroundColor Green
Write-Host "Для остановки нажмите Ctrl+C" -ForegroundColor Red
Write-Host ""

$restartCount = 0
$maxRestarts = 100

while ($restartCount -lt $maxRestarts) {
    $restartCount++
    $currentTime = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
    
    Write-Host "[$currentTime] Запуск бота (попытка #$restartCount)..." -ForegroundColor Green
    
    try {
        # Запускаем бота
        & node Bot.js
        
        Write-Host "[$currentTime] Бот завершил работу" -ForegroundColor Yellow
    }
    catch {
        Write-Host "[$currentTime] Ошибка запуска бота: $($_.Exception.Message)" -ForegroundColor Red
    }
    
    Write-Host "[$currentTime] Перезапуск через 5 секунд..." -ForegroundColor Cyan
    Start-Sleep -Seconds 5
    Write-Host ""
}

Write-Host "Достигнут лимит перезапусков ($maxRestarts). Остановка." -ForegroundColor Red
