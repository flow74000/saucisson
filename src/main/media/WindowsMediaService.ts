import { spawn, type ChildProcess } from 'child_process';
import type { MediaInfo } from '../../shared/types';

export type MediaListener = (media: MediaInfo | null) => void;

interface RawPowerShellMediaPayload {
  hasMedia?: boolean;
  title?: string;
  artist?: string;
  album?: string;
  isPlaying?: boolean;
  thumbnail?: string | null;
  sourceApp?: string;
}

const POLL_INTERVAL_MS = 1600;
const RESTART_DELAY_MS = 5000;

/**
 * Script PowerShell 5.1 persistant lisant Windows SMTC (GlobalSystemMediaTransportControlsSessionManager)
 * sans aucune dépendance native C++. N'émet une ligne JSON UTF-8 que lors d'un changement d'état,
 * et ne ré-encode la miniature (128x128 JPEG base64) que lors d'un changement de morceau.
 */
const SMTC_POLL_SCRIPT = `
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8

Add-Type -AssemblyName System.Runtime.WindowsRuntime
Add-Type -AssemblyName System.Drawing

$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and
  $_.GetParameters().Count -eq 1 -and
  $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1'
})[0]

function Await-WinRt($WinRtTask, $ResultType) {
  $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
  $netTask = $asTask.Invoke($null, @($WinRtTask))
  $netTask.Wait(-1) | Out-Null
  return $netTask.Result
}

[Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime] | Out-Null
[Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties, Windows.Media.Control, ContentType = WindowsRuntime] | Out-Null
[Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType = WindowsRuntime] | Out-Null

$asStreamForRead = [System.IO.WindowsRuntimeStreamExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsStreamForRead' -and $_.GetParameters().Count -eq 1
} | Select-Object -First 1

function Convert-ThumbnailToDataUrl($thumbRef) {
  if ($null -eq $thumbRef -or $null -eq $asStreamForRead) {
    return $null
  }
  $netStream = $null
  $img = $null
  $bmp = $null
  $g = $null
  $outMs = $null
  try {
    $winrtStream = Await-WinRt ($thumbRef.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
    if ($null -eq $winrtStream) { return $null }
    $netStream = $asStreamForRead.Invoke($null, @($winrtStream))
    if ($null -eq $netStream) { return $null }
    $img = [System.Drawing.Image]::FromStream($netStream)
    if ($null -eq $img -or $img.Width -le 0 -or $img.Height -le 0) { return $null }

    $targetSize = 128
    $minSide = [Math]::Min($img.Width, $img.Height)
    $srcX = [int](($img.Width - $minSide) / 2)
    $srcY = [int](($img.Height - $minSide) / 2)
    $srcRect = New-Object System.Drawing.Rectangle($srcX, $srcY, $minSide, $minSide)
    $dstRect = New-Object System.Drawing.Rectangle(0, 0, $targetSize, $targetSize)

    $bmp = New-Object System.Drawing.Bitmap($targetSize, $targetSize)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.DrawImage($img, $dstRect, $srcRect, [System.Drawing.GraphicsUnit]::Pixel)

    $outMs = New-Object System.IO.MemoryStream
    $bmp.Save($outMs, [System.Drawing.Imaging.ImageFormat]::Jpeg)
    $b64 = [Convert]::ToBase64String($outMs.ToArray())
    return 'data:image/jpeg;base64,' + $b64
  } catch {
    return $null
  } finally {
    if ($null -ne $g) { $g.Dispose() }
    if ($null -ne $bmp) { $bmp.Dispose() }
    if ($null -ne $img) { $img.Dispose() }
    if ($null -ne $netStream) { $netStream.Dispose() }
    if ($null -ne $outMs) { $outMs.Dispose() }
  }
}

$mgr = Await-WinRt ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
$lastTrackKey = ''
$cachedThumb = $null
$lastEmittedSignature = $null

while ($true) {
  try {
    $session = $mgr.GetCurrentSession()
    $allSessions = $mgr.GetSessions()
    if ($null -ne $allSessions -and $allSessions.Count -gt 0) {
      $currentPlaying = $false
      if ($null -ne $session) {
        $curPb = $session.GetPlaybackInfo()
        if ($null -ne $curPb -and $curPb.PlaybackStatus.ToString() -eq 'Playing') {
          $currentPlaying = $true
        }
      }
      if (-not $currentPlaying) {
        foreach ($candidate in $allSessions) {
          $candPb = $candidate.GetPlaybackInfo()
          if ($null -ne $candPb -and $candPb.PlaybackStatus.ToString() -eq 'Playing') {
            $session = $candidate
            break
          }
        }
      }
    }

    if ($null -eq $session) {
      $sig = 'NONE'
      if ($sig -ne $lastEmittedSignature) {
        $lastEmittedSignature = $sig
        $lastTrackKey = ''
        $cachedThumb = $null
        [Console]::Out.WriteLine('{"hasMedia":false}')
        [Console]::Out.Flush()
      }
    } else {
      $props = Await-WinRt ($session.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
      $pb = $session.GetPlaybackInfo()
      $title = if ($null -ne $props -and $null -ne $props.Title) { [string]$props.Title } else { '' }
      $artist = if ($null -ne $props -and $null -ne $props.Artist) { [string]$props.Artist } else { '' }
      $album = if ($null -ne $props -and $null -ne $props.AlbumTitle) { [string]$props.AlbumTitle } else { '' }
      $sourceApp = if ($null -ne $session.SourceAppUserModelId) { [string]$session.SourceAppUserModelId } else { '' }
      $isPlaying = ($null -ne $pb -and $pb.PlaybackStatus.ToString() -eq 'Playing')

      if ([string]::IsNullOrWhiteSpace($title) -and [string]::IsNullOrWhiteSpace($artist)) {
        $sig = 'NONE'
        if ($sig -ne $lastEmittedSignature) {
          $lastEmittedSignature = $sig
          $lastTrackKey = ''
          $cachedThumb = $null
          [Console]::Out.WriteLine('{"hasMedia":false}')
          [Console]::Out.Flush()
        }
      } else {
        $trackKey = "$sourceApp|$title|$artist|$album"
        if ($trackKey -ne $lastTrackKey -or ($null -eq $cachedThumb -and $null -ne $props.Thumbnail)) {
          $lastTrackKey = $trackKey
          $cachedThumb = Convert-ThumbnailToDataUrl $props.Thumbnail
        }

        $thumbHash = if ($null -ne $cachedThumb) { $cachedThumb.Length } else { 0 }
        $sig = "$trackKey|$isPlaying|$thumbHash"
        if ($sig -ne $lastEmittedSignature) {
          $lastEmittedSignature = $sig
          $payload = [ordered]@{
            hasMedia = $true
            title = $title.Trim()
            artist = $artist.Trim()
            album = $album.Trim()
            isPlaying = [bool]$isPlaying
            thumbnail = $cachedThumb
            sourceApp = $sourceApp
          }
          [Console]::Out.WriteLine(($payload | ConvertTo-Json -Compress))
          [Console]::Out.Flush()
        }
      }
    }
  } catch {
    # Ignore une erreur WinRT transitoire (ex: onglet fermé en cours de lecture)
  }
  Start-Sleep -Milliseconds ${POLL_INTERVAL_MS}
}
`;

export class WindowsMediaService {
  private child: ChildProcess | null = null;
  private stdoutBuffer = '';
  private running = false;
  private restartTimer: NodeJS.Timeout | null = null;
  private latestMedia: MediaInfo | null = null;
  private listeners = new Set<MediaListener>();

  public start(): void {
    if (this.running) {
      return;
    }
    this.running = true;

    if (process.platform !== 'win32') {
      return;
    }

    this.spawnWorker();
  }

  public stop(): void {
    this.running = false;
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    this.killWorker();
  }

  public getLatestMedia(): MediaInfo | null {
    return this.latestMedia;
  }

  public onMedia(listener: MediaListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private spawnWorker(): void {
    if (!this.running || this.child) {
      return;
    }

    const encodedScript = Buffer.from(SMTC_POLL_SCRIPT, 'utf16le').toString('base64');
    const proc = spawn(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-EncodedCommand',
        encodedScript,
      ],
      {
        stdio: ['ignore', 'pipe', 'ignore'],
        windowsHide: true,
      }
    );

    this.child = proc;
    this.stdoutBuffer = '';

    proc.stdout?.setEncoding('utf8');
    proc.stdout?.on('data', (chunk: string) => {
      this.handleStdoutChunk(chunk);
    });

    proc.on('error', () => {
      if (this.child === proc) {
        this.child = null;
      }
      this.scheduleRestart();
    });

    proc.on('exit', () => {
      if (this.child === proc) {
        this.child = null;
      }
      this.scheduleRestart();
    });
  }

  private killWorker(): void {
    if (!this.child) {
      return;
    }
    const proc = this.child;
    this.child = null;
    proc.removeAllListeners();
    proc.stdout?.removeAllListeners();
    try {
      proc.kill();
    } catch {
      // Déjà arrêté
    }
  }

  private scheduleRestart(): void {
    if (!this.running || this.restartTimer) {
      return;
    }
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      if (this.running) {
        this.spawnWorker();
      }
    }, RESTART_DELAY_MS);
  }

  private handleStdoutChunk(chunk: string): void {
    this.stdoutBuffer += chunk;
    let newlineIdx = this.stdoutBuffer.indexOf('\n');

    while (newlineIdx !== -1) {
      const rawLine = this.stdoutBuffer.slice(0, newlineIdx).trim();
      this.stdoutBuffer = this.stdoutBuffer.slice(newlineIdx + 1);
      if (rawLine.startsWith('{')) {
        this.processJsonLine(rawLine);
      }
      newlineIdx = this.stdoutBuffer.indexOf('\n');
    }
  }

  private processJsonLine(line: string): void {
    try {
      const parsed = JSON.parse(line) as RawPowerShellMediaPayload;
      if (!parsed.hasMedia) {
        this.updateMedia(null);
        return;
      }

      const title = typeof parsed.title === 'string' ? parsed.title.trim() : '';
      const artist = typeof parsed.artist === 'string' ? parsed.artist.trim() : '';
      if (!title && !artist) {
        this.updateMedia(null);
        return;
      }

      const album =
        typeof parsed.album === 'string' && parsed.album.trim().length > 0
          ? parsed.album.trim()
          : undefined;
      const sourceApp =
        typeof parsed.sourceApp === 'string' && parsed.sourceApp.trim().length > 0
          ? parsed.sourceApp.trim()
          : undefined;
      const thumbnail =
        typeof parsed.thumbnail === 'string' && parsed.thumbnail.startsWith('data:image/')
          ? parsed.thumbnail
          : null;

      this.updateMedia({
        title: title || artist,
        artist,
        album,
        isPlaying: Boolean(parsed.isPlaying),
        thumbnail,
        sourceApp,
      });
    } catch {
      // Ignore une ligne partielle ou non-JSON
    }
  }

  private updateMedia(next: MediaInfo | null): void {
    this.latestMedia = next;
    for (const listener of this.listeners) {
      listener(next);
    }
  }
}
