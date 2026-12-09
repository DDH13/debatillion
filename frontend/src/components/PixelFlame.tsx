/** A small flickering pixel flame for the streak. */
export function PixelFlame({ size = 18 }: { size?: number }) {
  return (
    <svg className="pixel-flame" width={size} height={size * 1.25} viewBox="0 0 8 10" shapeRendering="crispEdges" aria-hidden="true">
      <g className="pixel-flame__outer">
        <rect x={3} y={0} width={2} height={2} fill="#ff4fa3" />
        <rect x={2} y={2} width={4} height={2} fill="#ff6b3d" />
        <rect x={1} y={4} width={6} height={4} fill="#ff6b3d" />
        <rect x={2} y={8} width={4} height={2} fill="#ff6b3d" />
      </g>
      <g className="pixel-flame__inner">
        <rect x={3} y={4} width={2} height={2} fill="#ffd166" />
        <rect x={2} y={6} width={4} height={3} fill="#ffd166" />
        <rect x={3} y={7} width={2} height={2} fill="#fff3c4" />
      </g>
    </svg>
  );
}
