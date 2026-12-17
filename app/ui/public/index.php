<?php

use App\Kernel;

if (is_file(dirname(__DIR__).'/.env.prod')) {
    $_SERVER['APP_RUNTIME_OPTIONS'] = ['dotenv_path' => '.env.prod'];
}

require_once dirname(__DIR__).'/vendor/autoload_runtime.php';

return static function (array $context) {
    return new Kernel($context['APP_ENV'], (bool) $context['APP_DEBUG']);
};
