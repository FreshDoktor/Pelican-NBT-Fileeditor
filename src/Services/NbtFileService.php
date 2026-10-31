<?php

namespace FreshDoktor\MinecraftNbtEditor\Services;

use App\Enums\ContainerStatus;
use App\Models\Server;
use App\Repositories\Daemon\DaemonFileRepository;
use App\Repositories\Daemon\DaemonServerRepository;
use Exception;
use Illuminate\Http\Client\RequestException;

/**
 * The files of the editor. The browser parses and writes NBT itself and exchanges the files straight
 * with the daemon through signed links, so they never pass the panel and aren't bound by the size limit
 * of Livewire requests. The panel only hands out the links and swaps a saved file in.
 *
 * @phpstan-type FileInfo array{size: int, modified: string}
 */
class NbtFileService
{
    public static function isJavaServer(Server $server): bool
    {
        $server->loadMissing('egg');

        $tags = $server->egg->tags ?? [];

        return in_array('nbt_editor', $server->egg->features ?? [])
            || (in_array('minecraft', $tags) && !in_array('proxy', $tags) && !in_array('bedrock', $tags));
    }

    public function isNbtFile(Server $server, string $path): bool
    {
        $extension = strtolower(pathinfo($path, PATHINFO_EXTENSION));

        return in_array($extension, config('minecraft-nbt-editor.extensions', []), true)
            || (in_array($extension, config('minecraft-nbt-editor.minecraft_extensions', []), true) && self::isJavaServer($server));
    }

    /**
     * Whether Minecraft is stopped, it overwrites some files on its own while it runs.
     */
    public function isOffline(Server $server): bool
    {
        try {
            $state = app(DaemonServerRepository::class)->setServer($server)->getDetails(5)['state'] ?? null;
        } catch (Exception) {
            return false;
        }

        return $state === ContainerStatus::Offline->value;
    }

    /**
     * Size and last change of a file, null if it doesn't exist.
     *
     * @return FileInfo|null
     */
    public function getFileInfo(Server $server, string $path): ?array
    {
        try {
            $files = app(DaemonFileRepository::class)->setServer($server)->getDirectory($this->directoryOf($path));
        } catch (RequestException $exception) {
            if ($exception->response->status() === 404) {
                return null;
            }

            throw $exception;
        }

        foreach ($files as $file) {
            if (is_array($file) && ($file['name'] ?? null) === basename($path) && ($file['file'] ?? false)) {
                return ['size' => (int) ($file['size'] ?? 0), 'modified' => (string) ($file['modified'] ?? '')];
            }
        }

        return null;
    }

    public function directoryOf(string $path): string
    {
        $directory = dirname($path);

        return $directory === '.' ? '/' : $directory;
    }
}
