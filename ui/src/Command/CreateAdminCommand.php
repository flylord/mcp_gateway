<?php

declare(strict_types=1);

namespace App\Command;

use App\Service\UserService;
use Symfony\Component\Console\Attribute\Argument;
use Symfony\Component\Console\Attribute\AsCommand;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Style\SymfonyStyle;

#[AsCommand(name: 'app:admin:create', description: 'Creates an admin and prints the temporary password and TOTP setup')]
final readonly class CreateAdminCommand {
    public function __construct(private UserService $users) {
    }

    public function __invoke(SymfonyStyle $io, #[Argument('Username of the new admin')] string $username): int {
        $result = $this->users->create(trim($username), true);
        $credentials = $result['credentials'];
        if ($result['error'] !== null || $credentials === null) {
            $io->error($result['error'] ?? 'The admin was not created.');

            return Command::FAILURE;
        }
        $io->success('Created admin '.$credentials->username.'. The password must be changed at first sign in.');
        $io->writeln('Temporary password: '.$credentials->password);
        $io->writeln('TOTP URI: '.$credentials->totpUri);
        $io->newLine();
        $io->writeln('Scan with an authenticator app:');
        $io->writeln($this->users->terminalQr((string) $credentials->totpUri));

        return Command::SUCCESS;
    }
}
