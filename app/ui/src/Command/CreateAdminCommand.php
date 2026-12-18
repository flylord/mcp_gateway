<?php

declare(strict_types=1);

namespace App\Command;

use App\Service\UserService;
use Symfony\Component\Console\Attribute\Argument;
use Symfony\Component\Console\Attribute\AsCommand;
use Symfony\Component\Console\Attribute\Option;
use Symfony\Component\Console\Command\Command;
use Symfony\Component\Console\Style\SymfonyStyle;

#[AsCommand(name: 'app:admin:create', description: 'Creates an admin with the password you enter and prints the TOTP setup')]
final readonly class CreateAdminCommand {
    public function __construct(private UserService $users) {
    }

    public function __invoke(
        SymfonyStyle $io,
        #[Argument('Email of the new admin')] string $username,
        #[Option('Password of the new admin; asked for when omitted')] ?string $password = null,
    ): int {
        if ($password === null) {
            $password = (string) $io->askHidden('Password');
            if ($password !== (string) $io->askHidden('Repeat password')) {
                $io->error('The passwords do not match.');

                return Command::FAILURE;
            }
        }
        $result = $this->users->createWithSecrets(trim($username), true, $password);
        $credentials = $result['credentials'];
        if ($result['error'] !== null || $credentials === null) {
            $io->error($result['error'] ?? 'The admin was not created.');

            return Command::FAILURE;
        }
        $io->success('Created admin '.$credentials->username.'.');
        $io->writeln('TOTP URI: '.$credentials->totpUri);
        $io->newLine();
        $io->writeln('Scan with an authenticator app:');
        $io->writeln($this->users->terminalQr($credentials->totpUri));

        return Command::SUCCESS;
    }
}
