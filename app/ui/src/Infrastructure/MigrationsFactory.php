<?php

declare(strict_types=1);

namespace App\Infrastructure;

use Doctrine\DBAL\Connection;
use Doctrine\Migrations\Configuration\Connection\ExistingConnection;
use Doctrine\Migrations\Configuration\Migration\ConfigurationArray;
use Doctrine\Migrations\DependencyFactory;

final class MigrationsFactory {
    public static function create(Connection $connection, string $directory): DependencyFactory {
        $config = new ConfigurationArray([
            'migrations_paths' => ['DoctrineMigrations' => $directory],
            'all_or_nothing' => false,
            'transactional' => false,
        ]);

        return DependencyFactory::fromConnection($config, new ExistingConnection($connection));
    }
}
