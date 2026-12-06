import React from 'react';
import { Music } from 'lucide-react';
import type { MediaInfo } from '../../../shared/types';
import { useMedia } from '../../hooks/useMedia';
import { useOverlayControl } from '../../hooks/useOverlayControl';
import { WidgetFrame } from '../WidgetFrame';

const PREVIEW_MEDIA: MediaInfo = {
  title: 'Midnight City',
  artist: 'M83 · Aperçu placement',
  isPlaying: true,
  thumbnail: null,
};

export const MusicWidget: React.FC = () => {
  const { media } = useMedia();
  const { state } = useOverlayControl();

  const locked = state?.locked ?? false;
  const widgetOptions = state?.widgets?.music?.options;
  const showThumbnail = widgetOptions?.showThumbnail !== false;
  const showEqualizer = widgetOptions?.showEqualizer !== false;
  const hideWhenPaused = widgetOptions?.hideWhenPaused === true;

  // En mode déverrouillé sans lecture active, affiche un morceau factice pour faciliter le placement
  const effectiveMedia: MediaInfo | null =
    media ?? (!locked ? PREVIEW_MEDIA : null);

  const isPlaying = Boolean(effectiveMedia?.isPlaying);
  const shouldHide = locked && hideWhenPaused && !isPlaying;

  const displayTitle = effectiveMedia?.title || 'Aucune lecture';
  const displayArtist = effectiveMedia?.artist || 'Windows Media';

  return (
    <WidgetFrame title="Musique en cours" locked={locked} glass={false}>
      <div
        className={`w-full h-full glass-panel rounded-2xl px-3 py-2 flex items-center gap-3 overflow-hidden transition-opacity duration-500 ${
          shouldHide ? 'opacity-0 pointer-events-none' : 'opacity-100'
        }`}
      >
        {/* Pochette 44 x 44px */}
        {showThumbnail && (
          <div className="w-11 h-11 rounded-xl overflow-hidden shrink-0 shadow-sm bg-white/5 border border-white/10 flex items-center justify-center">
            {effectiveMedia?.thumbnail ? (
              <img
                src={effectiveMedia.thumbnail}
                alt={displayTitle}
                draggable={false}
                className="w-full h-full object-cover"
              />
            ) : (
              <Music className="w-5 h-5 text-zinc-400" />
            )}
          </div>
        )}

        {/* Titre & Artiste */}
        <div className="flex-1 min-w-0 flex flex-col justify-center leading-tight">
          <span
            title={displayTitle}
            className="text-sm font-semibold text-white truncate drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]"
          >
            {displayTitle}
          </span>
          <span
            title={displayArtist}
            className="text-xs text-zinc-400 truncate mt-0.5 drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]"
          >
            {displayArtist}
          </span>
        </div>

        {/* Égaliseur minimaliste 3 barres */}
        {showEqualizer && (
          <div
            aria-hidden="true"
            className="flex items-end gap-[3px] h-4 shrink-0 px-0.5"
          >
            <span
              style={
                isPlaying
                  ? { animationDuration: '0.82s', animationDelay: '0ms' }
                  : undefined
              }
              className={`w-0.5 rounded-full transition-all duration-300 ${
                isPlaying
                  ? 'h-3.5 bg-white/80 music-eq-bar'
                  : 'h-1.5 bg-white/30'
              }`}
            />
            <span
              style={
                isPlaying
                  ? { animationDuration: '0.98s', animationDelay: '180ms' }
                  : undefined
              }
              className={`w-0.5 rounded-full transition-all duration-300 ${
                isPlaying
                  ? 'h-4 bg-white/80 music-eq-bar'
                  : 'h-2 bg-white/30'
              }`}
            />
            <span
              style={
                isPlaying
                  ? { animationDuration: '0.74s', animationDelay: '340ms' }
                  : undefined
              }
              className={`w-0.5 rounded-full transition-all duration-300 ${
                isPlaying
                  ? 'h-3 bg-white/80 music-eq-bar'
                  : 'h-1.5 bg-white/30'
              }`}
            />
          </div>
        )}
      </div>
    </WidgetFrame>
  );
};
