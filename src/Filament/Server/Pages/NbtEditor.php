<?php

namespace FreshDoktor\MinecraftNbtEditor\Filament\Server\Pages;

use App\Enums\SubuserPermission;
use App\Filament\Server\Resources\Files\FileResource;
use App\Filament\Server\Resources\Files\Pages\ListFiles;
use App\Models\Server;
use Filament\Facades\Filament;
use Filament\Panel;
use Filament\Resources\Pages\Page;
use Filament\Resources\Pages\PageRegistration;
use FreshDoktor\MinecraftNbtEditor\Services\NbtFileService;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Routing\Route;
use Illuminate\Support\Facades\Route as RouteFacade;
use Livewire\Attributes\Locked;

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
