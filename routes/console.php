<?php

use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Schedule;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

Schedule::command('backup:run')
    ->weeklyOn(0, '02:00')
    ->withoutOverlapping()
    ->onFailure(function () {
        logger()->error('Backup mingguan RKAT ke Google Drive gagal.');
    });

// Pembersihan otomatis mingguan setelah backup selesai (jam 02:30 pagi)
Schedule::command('backup:clean')
    ->weeklyOn(0, '02:30')
    ->withoutOverlapping();
