import React from 'react';
import { isObsMode } from '../hooks/useOverlayControl';

export interface WidgetFrameProps {
  title?: string;
  locked: boolean;
  glass?: boolean;
  children: React.ReactNode;
}

export const WidgetFrame: React.FC<WidgetFrameProps> = ({
  locked,
  children,
}) => {
  const isLocked = locked || isObsMode();

  return (
    /* Inset invisible de 4px (p-1, sans drag) pour conserver l'accès aux bords de redimensionnement natifs Windows */
    <div className="w-full h-full p-1 box-border bg-transparent select-none">
      <div
        className={`w-full h-full bg-transparent relative flex flex-col min-h-0 select-none ${
          isLocked
            ? 'widget-no-drag pointer-events-none'
            : 'widget-drag-surface cursor-grab active:cursor-grabbing'
        }`}
      >
        {children}
      </div>
    </div>
  );
};
