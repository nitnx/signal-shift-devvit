import { memo } from 'react';
import type { Tile } from '../shared/puzzle';

interface Props {
  tile: Tile;
  index: number;
  /** Cumulative rotation in degrees (monotonic so the CSS transition always spins clockwise). */
  angle: number;
  lit: boolean;
  pulse: boolean;
  disabled: boolean;
  onTap: (index: number) => void;
}

/** SVG strokes for each port at rotation 0 (centre -> edge). N, E, S, W. */
const ARMS: Record<string, string> = {
  N: 'M50 50 V0',
  E: 'M50 50 H100',
  S: 'M50 50 V100',
  W: 'M50 50 H0',
};

const PORTS: Record<Tile['type'], string[]> = {
  straight: ['N', 'S'],
  elbow: ['N', 'E'],
  tee: ['N', 'E', 'W'],
  cross: ['N', 'E', 'S', 'W'],
  source: ['N'],
  sink: ['N'],
  relay: ['N', 'S'],
};

const NAMES: Record<Tile['type'], string> = {
  straight: 'straight wire',
  elbow: 'elbow wire',
  tee: 'T-junction',
  cross: 'cross junction',
  source: 'signal source',
  sink: 'sink',
  relay: 'locked relay',
};

function TileViewBase({ tile, index, angle, lit, pulse, disabled, onTap }: Props) {
  const { type } = tile;
  return (
    <button
      type="button"
      className={`tile ${type} ${lit ? 'lit' : ''} ${tile.locked ? 'locked' : ''} ${pulse ? 'pulse' : ''}`}
      onClick={() => onTap(index)}
      disabled={disabled}
      aria-label={`${NAMES[type]}, row ${Math.floor(index / 5) + 1} column ${(index % 5) + 1}, ${lit ? 'powered' : 'unpowered'}`}
    >
      <svg viewBox="0 0 100 100" style={{ transform: `rotate(${angle}deg)` }} aria-hidden="true">
        <g className="wire" fill="none" strokeLinecap="round">
          {PORTS[type].map((p) => (
            <path key={p} d={ARMS[p]} />
          ))}
        </g>
        {type === 'source' ? <circle className="node" cx="50" cy="50" r="17" /> : null}
        {type === 'sink' ? (
          <>
            <circle className="node ring" cx="50" cy="50" r="19" />
            <circle className="node dot" cx="50" cy="50" r="7" />
          </>
        ) : null}
        {type === 'relay' ? <rect className="node" x="36" y="36" width="28" height="28" rx="6" /> : null}
        {type === 'tee' || type === 'cross' ? <circle className="hub" cx="50" cy="50" r="7" /> : null}
      </svg>
    </button>
  );
}

export const TileView = memo(TileViewBase);
