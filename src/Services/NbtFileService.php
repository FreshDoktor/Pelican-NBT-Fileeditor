<?php

namespace FreshDoktor\MinecraftNbtEditor\Services;

use App\Enums\ContainerStatus;
use App\Enums\NodeJwtScope;
use App\Models\Server;
use App\Models\User;
use App\Repositories\Daemon\DaemonFileRepository;
use App\Repositories\Daemon\DaemonServerRepository;
use App\Services\Nodes\NodeJWTService;
use Carbon\CarbonImmutable;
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
    // Suffixes of the copies a file is replaced with, so it is never only half written.
    protected const NEW_SUFFIX = '.nbteditor-new';

    protected const OLD_SUFFIX = '.nbteditor-old';

    // Minutes a link handed to the browser stays valid.
    protected const LINK_MINUTES = 15;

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

    /**
     * Link the browser downloads a file with, straight from the daemon. It works once.
     */
    public function getDownloadLink(Server $server, User $user, string $path): string
    {
        $token = app(NodeJWTService::class)
            ->setExpiresAt(CarbonImmutable::now()->addMinutes(self::LINK_MINUTES))
            ->setScopes(NodeJwtScope::FileDownload)
            ->setUser($user)
            ->setClaims([
                'file_path' => $path,
                'server_uuid' => $server->uuid,
            ])
            ->handle($server->node, $user->id.$server->uuid);

        return $server->node->getConnectionAddress().'/download/file?token='.$token->toString();
    }

    /**
     * Link the browser uploads a saved file with, the same kind the file manager uses.
     */
    public function getUploadLink(Server $server, User $user): string
    {
        $token = app(NodeJWTService::class)
            ->setExpiresAt(CarbonImmutable::now()->addMinutes(self::LINK_MINUTES))
            ->setScopes(NodeJwtScope::FileUpload)
            ->setUser($user)
            ->setClaims(['server_uuid' => $server->uuid])
            ->handle($server->node, $user->id.$server->uuid);

        return $server->node->getConnectionAddress().'/upload/file?token='.$token->toString();
    }

    /**
     * Name of the copy the browser uploads a saved file to.
     */
    public function getUploadName(string $path): string
    {
        return basename($path).self::NEW_SUFFIX;
    }

    public function directoryOf(string $path): string
    {
        $directory = dirname($path);

        return $directory === '.' ? '/' : $directory;
    }

    /**
     * Swap a file for the copy the browser uploaded, without a moment in which it is half written.
     * The size tells whether the upload arrived in one piece.
     *
     * @return bool whether the file was replaced
     */
    public function replaceWithUpload(Server $server, string $path, int $size): bool
    {
        $repository = app(DaemonFileRepository::class)->setServer($server);
        $directory = $this->directoryOf($path);
        $name = basename($path);
        $new = $this->getUploadName($path);
        $old = $name.self::OLD_SUFFIX;

        if (($this->getFileInfo($server, "$directory/$new")['size'] ?? null) !== $size) {
            $this->deleteQuietly($server, $directory, $new);

            return false;
        }

        // The daemon doesn't overwrite on renames, so a copy left behind by an earlier attempt has to go first.
        $this->deleteQuietly($server, $directory, $old);

        $repository->renameFiles($directory, [['from' => $name, 'to' => $old]]);

        try {
            $repository->renameFiles($directory, [['from' => $new, 'to' => $name]]);
        } catch (Exception $exception) {
            $repository->renameFiles($directory, [['from' => $old, 'to' => $name]]);

            throw $exception;
        }

        $this->deleteQuietly($server, $directory, $old);

        return true;
    }

    /**
     * Remove what a save that went wrong left behind.
     */
    public function discardUpload(Server $server, string $path): void
    {
        $this->deleteQuietly($server, $this->directoryOf($path), $this->getUploadName($path));
    }

    protected function deleteQuietly(Server $server, string $directory, string $name): void
    {
        try {
            app(DaemonFileRepository::class)->setServer($server)->deleteFiles($directory, [$name]);
        } catch (RequestException) {
            // Not there.
        }
    }
}
