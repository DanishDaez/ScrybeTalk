import { describe, it, expect, vi } from "vitest";
import { PlaybackSpeedControl } from "../PlaybackSpeedControl";

describe("Learning Task 5: PlaybackSpeedControl Component", () => {
  it("renders speed control component without crashing", () => {
    const handleSpeedChange = vi.fn();
    const element = PlaybackSpeedControl({
      currentSpeed: 1.0,
      availableSpeeds: [0.5, 0.75, 1.0, 1.25, 1.5, 2.0],
      onSpeedChange: handleSpeedChange,
    });

    expect(element).toBeDefined();
  });
});
