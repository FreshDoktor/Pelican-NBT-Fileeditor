<?php

namespace FreshDoktor\MinecraftNbtEditor\Services;

use App\Enums\ContainerStatus;
use App\Models\Server;
use App\Repositories\Daemon\DaemonServerRepository;
use Exception;

/**
 * The files of the editor. The browser parses and writes NBT itself and exchanges the files straight
 * with the daemon through signed links, so they never pass the panel and aren't bound by the size limit
 * of Livewire requests. The panel only hands out the links and swaps a saved file in.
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
}
