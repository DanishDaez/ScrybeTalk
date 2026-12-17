import React from "react";

export interface PlaybackSpeedControlProps {
  currentSpeed: number;
  availableSpeeds?: number[];
  onSpeedChange: (speed: number) => void;
}

const DEFAULT_SPEEDS = [0.5, 0.75, 1.0, 1.25, 1.5, 2.0];

/**
 * Playback speed selector component for the audio player.
 */
export function PlaybackSpeedControl({
  currentSpeed,
  availableSpeeds = DEFAULT_SPEEDS,
  onSpeedChange,
}: PlaybackSpeedControlProps): React.ReactElement {
  return (
    <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg text-xs font-medium">
      <span className="text-slate-500 px-1 select-none">Speed:</span>
      {availableSpeeds.map((speed) => {
        const isSelected = Math.abs(currentSpeed - speed) < 0.01;
        return (
          <button
            key={speed}
            type="button"
            onClick={() => onSpeedChange(speed)}
            className={`px-2 py-0.5 rounded transition-all ${
              isSelected
                ? "bg-indigo-600 text-white shadow-sm font-semibold"
                : "text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
            }`}
          >
            {speed}x
          </button>
        );
      })}
    </div>
  );
}
