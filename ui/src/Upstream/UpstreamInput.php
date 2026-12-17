<?php

namespace App\Upstream;

use Symfony\Component\Yaml\Exception\ParseException;
use Symfony\Component\Yaml\Yaml;

/** Validates the upstream form with the same rules the gateway applies to a row. */
final class UpstreamInput {
    public const string NAME_PATTERN = '/^[a-z0-9][a-z0-9_-]{0,63}$/';
    private const string HEADER_PATTERN = '/^[A-Za-z0-9!#$%&\'*+.^_`|~-]+$/';
    private const array RESERVED_HEADERS = ['accept', 'content-type', 'content-length', 'host', 'cookie', 'mcp-session-id', 'mcp-protocol-version'];

    /**
     * @param array<string, mixed> $form
     * @param array<string, mixed>|null $current stored row when editing
     */
    public static function parse(array $form, ?array $current, bool $nameTaken): UpstreamInputResult {
        $errors = [];
        $value = static fn (string $key): string => trim((string) ($form[$key] ?? ''));

        $name = $current === null ? $value('name') : (string) $current['name'];
        if ($current === null) {
            if (preg_match(self::NAME_PATTERN, $name) !== 1) {
                $errors['name'] = 'Use 1 to 64 lowercase letters, digits, "_" or "-", starting with a letter or digit.';
            } elseif ($nameTaken) {
                $errors['name'] = 'An MCP server with this name already exists.';
            }
        }

        $type = $value('type');
        if (!in_array($type, ['mcp', 'rest'], true)) {
            $errors['type'] = 'Choose MCP or REST.';
        }

        $url = $value('url');
        $scheme = strtolower((string) parse_url($url, PHP_URL_SCHEME));
        if (filter_var($url, FILTER_VALIDATE_URL) === false || !in_array($scheme, ['http', 'https'], true)) {
            $errors['url'] = 'Enter an http or https URL.';
        }

        $authType = $value('auth_type');
        if (!in_array($authType, ['bearer', 'basic', 'api_key'], true)) {
            $errors['auth_type'] = 'Choose bearer, basic or API key.';
        }

        $header = null;
        if ($authType === 'api_key') {
            $header = $value('auth_header');
            if (preg_match(self::HEADER_PATTERN, $header) !== 1 || in_array(strtolower($header), self::RESERVED_HEADERS, true)) {
                $errors['auth_header'] = 'Enter a header name other than Accept, Content-Type, Content-Length, Host, Cookie, Mcp-Session-Id or Mcp-Protocol-Version.';
            }
        }

        $mode = $value('auth_mode');
        if (!in_array($mode, ['shared', 'per_user'], true)) {
            $errors['auth_mode'] = 'Choose shared or per user.';
        }

        $secret = null;
        if ($mode === 'shared') {
            $mustReplace = $current === null || $current['secret'] === null || $current['auth_type'] !== $authType;
            if ($authType === 'basic') {
                $user = $value('basic_user');
                $password = (string) ($form['basic_password'] ?? '');
                if (str_contains($user, ':')) {
                    $errors['basic_user'] = 'The user name may not contain ":".';
                } elseif ($user !== '' || $password !== '') {
                    if ($user === '' || $password === '') {
                        $errors['basic_password'] = 'Enter both user name and password.';
                    } else {
                        $secret = $user.':'.$password;
                    }
                } elseif ($mustReplace) {
                    $errors['basic_password'] = 'Enter the user name and password.';
                }
            } else {
                $plain = $value('secret');
                if ($plain !== '') {
                    $secret = $plain;
                } elseif ($mustReplace) {
                    $errors['secret'] = 'Enter the token.';
                }
            }
        }

        $restConfig = null;
        $restText = trim((string) ($form['rest_config'] ?? ''));
        if ($type === 'rest') {
            $restConfig = self::restConfig($restText, $errors);
        } elseif ($restText !== '') {
            $errors['rest_config'] = 'Only REST servers take a REST config.';
        }

        return new UpstreamInputResult($errors, [
            'name' => $name,
            'type' => $type,
            'url' => $url,
            'auth_type' => $authType,
            'auth_header' => $header,
            'auth_mode' => $mode,
            'rest_config' => $restConfig,
        ], $secret);
    }

    /** @param array<string, string> $errors */
    private static function restConfig(string $text, array &$errors): ?string {
        if ($text === '') {
            $errors['rest_config'] = 'REST servers need an openapi or tools block.';

            return null;
        }
        try {
            $config = json_validate($text) ? json_decode($text, true) : Yaml::parse($text);
        } catch (ParseException $e) {
            $errors['rest_config'] = 'Not valid YAML or JSON: '.$e->getMessage();

            return null;
        }
        $problem = self::restProblem($config);
        if ($problem !== null) {
            $errors['rest_config'] = $problem;

            return null;
        }

        return json_encode($config, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
    }

    private static function restProblem(mixed $config): ?string {
        if (!is_array($config) || array_is_list($config)) {
            return 'The REST config must be a mapping with openapi or tools.';
        }
        if (!isset($config['openapi']) && !isset($config['tools'])) {
            return 'The REST config needs an openapi or tools block.';
        }
        if (isset($config['openapi'])) {
            $openapi = $config['openapi'];
            if (!is_array($openapi) || array_is_list($openapi)) {
                return 'openapi must be a mapping.';
            }
            $spec = $openapi['spec'] ?? null;
            $specIsUrl = is_string($spec) && preg_match('#^https?://\S+$#', trim($spec)) === 1;
            if (!$specIsUrl && (!is_array($spec) || array_is_list($spec))) {
                return 'openapi.spec must be an http(s) URL or an inline spec.';
            }
            $operations = $openapi['operations'] ?? null;
            if (!is_array($operations) || $operations === [] || !array_is_list($operations)) {
                return 'openapi.operations must be a non empty list of operationIds.';
            }
            foreach ($operations as $operation) {
                if (!is_string($operation) || $operation === '') {
                    return 'openapi.operations must be a non empty list of operationIds.';
                }
            }
            $descriptions = $openapi['descriptions'] ?? [];
            if (!is_array($descriptions)) {
                return 'openapi.descriptions must map operationIds to text.';
            }
            foreach ($descriptions as $id => $text) {
                if (!is_string($text) || !in_array((string) $id, $operations, true)) {
                    return 'openapi.descriptions must map operationIds from operations to text.';
                }
            }
        }
        if (isset($config['tools'])) {
            $tools = $config['tools'];
            if (!is_array($tools) || $tools === [] || !array_is_list($tools)) {
                return 'tools must be a non empty list.';
            }
            foreach ($tools as $tool) {
                if (!is_array($tool) || !is_string($tool['name'] ?? null)) {
                    return 'Every tool needs a name.';
                }
            }
        }

        return null;
    }
}
