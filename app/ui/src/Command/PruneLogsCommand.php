<?php

declare(strict_types=1);

namespace App\Command;

use App\Service\ConnectionLogService;
use Symfony\Component\Console\Attribute\AsCommand;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Style\SymfonyStyle;

#[AsCommand(name: 'app:logs:prune', description: 'Deletes MCP connection log rows older than 30 days')]
final readonly class PruneLogsCommand {
    public function __construct(private ConnectionLogService $logs) {
    }

    public function __invoke(SymfonyStyle $io): int {
        $io->writeln('Deleted '.$this->logs->prune().' connection log rows older than '.ConnectionLogService::KEEP_DAYS.' days');

        return Command::SUCCESS;
    }
}
