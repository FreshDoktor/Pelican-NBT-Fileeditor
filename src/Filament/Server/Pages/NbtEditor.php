<?php

namespace FreshDoktor\MinecraftNbtEditor\Filament\Server\Pages;

use App\Enums\SubuserPermission;
use App\Facades\Activity;
use App\Filament\Server\Resources\Files\FileResource;
use App\Filament\Server\Resources\Files\Pages\ListFiles;
use App\Models\Server;
use Exception;
use Filament\Facades\Filament;
use Filament\Panel;
use Filament\Resources\Pages\Page;
use Filament\Resources\Pages\PageRegistration;
use FreshDoktor\MinecraftNbtEditor\Services\NbtFileService;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Routing\Route;
use Illuminate\Support\Facades\Route as RouteFacade;
use Livewire\Attributes\Locked;
use Livewire\Attributes\Renderless;

/**
 * The editor of a file. The tree lives in the browser (see resources/js), this page only hands out the
 * links to load and save the file with, so every method it calls is renderless.
 */
class NbtEditor extends Page
{
    public const PLUGIN_ID = 'minecraft-nbt-editor';

    protected static string $resource = FileResource::class;

    protected string $view = 'minecraft-nbt-editor::pages.nbt-editor';

    protected static ?string $title = '';

    #[Locked]
    public string $path;

    public function mount(string $path): void
    {
        abort_unless(user()?->can(SubuserPermission::FileReadContent, $this->getServer()), 403);
        abort_unless($this->service()->isNbtFile($this->getServer(), $path), 404);

        $this->path = $path;
    }

    protected function getServer(): Server
    {
        $server = Filament::getTenant();

        abort_unless($server instanceof Server, 404);

        return $server;
    }

    protected function service(): NbtFileService
    {
        return app(NbtFileService::class);
    }

    public function canSave(): bool
    {
        $server = $this->getServer();

        // The upload link works for the whole server, the file manager asks for this permission as well.
        return user()?->can(SubuserPermission::FileUpdate, $server) && user()->can(SubuserPermission::FileCreate, $server);
    }

    /**
     * Link to the file and what the editor has to know about it.
     *
     * @return array{error?: string, url?: string, size?: int, modified?: string, offline?: bool, canSave?: bool}
     */
    #[Renderless]
    public function openFile(): array
    {
        $server = $this->getServer();

        abort_unless(user()?->can(SubuserPermission::FileReadContent, $server), 403);

        try {
            $file = $this->service()->getFileInfo($server, $this->path);
        } catch (Exception $exception) {
            report($exception);

            return ['error' => 'load_failed'];
        }

        if ($file === null) {
            return ['error' => 'not_found'];
        }

        if ($file['size'] > (int) config(self::PLUGIN_ID.'.max_file_size_mb', 32) * 1024 * 1024) {
            return ['error' => 'too_large'];
        }

        Activity::event('server:file.read')
            ->property('file', $this->path)
            ->log();

        return [
            ...$file,
            'url' => $this->service()->getDownloadLink($server, user(), $this->path),
            'offline' => $this->service()->isOffline($server),
            'canSave' => $this->canSave(),
        ];
    }

    /**
     * Where the browser uploads a saved file to.
     *
     * @param  string|null  $modified  last change of the file when it was loaded, null to overwrite it whatever happened since
     * @return array{failed?: bool, conflict?: bool, url?: string, directory?: string, name?: string}
     */
    #[Renderless]
    public function prepareSave(?string $modified): array
    {
        $server = $this->getServer();

        abort_unless($this->canSave(), 403);

        try {
            if ($modified !== null && ($this->service()->getFileInfo($server, $this->path)['modified'] ?? null) !== $modified) {
                return ['conflict' => true];
            }
        } catch (Exception $exception) {
            report($exception);

            return ['failed' => true];
        }

        return [
            'url' => $this->service()->getUploadLink($server, user()),
            'directory' => $this->service()->directoryOf($this->path),
            'name' => $this->service()->getUploadName($this->path),
        ];
    }

    /**
     * Swap the file for the copy the browser uploaded.
     *
     * @return array{ok: bool, modified?: string}
     */
    #[Renderless]
    public function finishSave(int $size): array
    {
        $server = $this->getServer();

        abort_unless($this->canSave(), 403);

        try {
            if (!$this->service()->replaceWithUpload($server, $this->path, $size)) {
                return ['ok' => false];
            }
        } catch (Exception $exception) {
            report($exception);

            return ['ok' => false];
        }

        Activity::event('server:file.write')
            ->property('file', $this->path)
            ->log();

        return ['ok' => true, 'modified' => $this->service()->getFileInfo($server, $this->path)['modified'] ?? ''];
    }

    #[Renderless]
    public function abortSave(): void
    {
        abort_unless($this->canSave(), 403);

        $this->service()->discardUpload($this->getServer(), $this->path);
    }

    /**
     * Texts and settings of the editor, handed to its script.
     *
     * @return array<string, mixed>
     */
    public function getEditorConfig(): array
    {
        return [
            'fileName' => basename($this->path),
            'listUrl' => ListFiles::getUrl(['path' => dirname($this->path) === '.' ? '' : dirname($this->path)]),
            'strings' => trans(self::PLUGIN_ID.'::strings.editor'),
        ];
    }

    public function getEditorSource(): string
    {
        $js = dirname(__DIR__, 4).'/resources/js';

        return file_get_contents("$js/nbt.js")."\n".file_get_contents("$js/nbt-editor.js");
    }

    /**
     * @return array<int|string, string>
     */
    public function getBreadcrumbs(): array
    {
        $resource = static::getResource();

        $breadcrumbs = [
            $resource::getUrl() => $resource::getBreadcrumb(),
        ];

        $parts = explode('/', $this->path);
        $fileName = array_pop($parts);

        $previousParts = '';

        foreach ($parts as $part) {
            $previousParts = $previousParts.'/'.$part;
            $breadcrumbs[ListFiles::getUrl(['path' => ltrim($previousParts, '/')])] = $part;
        }

        $breadcrumbs[] = $fileName;

        return $breadcrumbs;
    }

    public static function getUrl(array $parameters = [], bool $isAbsolute = true, ?string $panel = null, ?Model $tenant = null, bool $shouldGuessMissingParameters = false, ?string $configuration = null): string
    {
        return parent::getUrl($parameters, $isAbsolute, $panel, $tenant, $shouldGuessMissingParameters, $configuration).'/';
    }

    public static function route(string $path): PageRegistration
    {
        return new PageRegistration(
            page: static::class,
            route: fn (Panel $panel): Route => RouteFacade::get($path, static::class)
                ->middleware(static::getRouteMiddleware($panel))
                ->withoutMiddleware(static::getWithoutRouteMiddleware($panel))
                ->where('path', '.*'),
        );
    }
}
