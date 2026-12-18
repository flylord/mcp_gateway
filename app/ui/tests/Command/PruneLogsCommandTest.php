<?php

declare(strict_types=1);

namespace App\Tests\Command;

use App\Tests\Support\Db;
use Symfony\Bundle\FrameworkBundle\Console\Application;
use Symfony\Bundle\FrameworkBundle\Test\WebTestCase;
use Symfony\Component\Console\Tester\CommandTester;

final class PruneLogsCommandTest extends WebTestCase {
    public function testDeletesRowsOlderThan30Days(): void {
        $client = self::createClient();
        $db = new Db($client);
        $db->reset();
        $db->connection()->executeStatement("INSERT INTO connection_log (upstream, method, interrupted, ip, duration_ms, created_at) VALUES ('b2b', 'POST', 0, '192.0.2.1', 1, UTC_TIMESTAMP(3) - INTERVAL 31 DAY), ('b2b', 'GET', 0, '192.0.2.1', 1, UTC_TIMESTAMP(3) - INTERVAL 29 DAY)");
        $kernel = self::$kernel;
        self::assertNotNull($kernel);
        $tester = new CommandTester((new Application($kernel))->find('app:logs:prune'));

        self::assertSame(0, $tester->execute([]));
        self::assertStringContainsString('Deleted 1 connection log rows older than 30 days', $tester->getDisplay());
        self::assertSame(['GET'], $db->connection()->fetchFirstColumn('SELECT method FROM connection_log'));
    }
}
